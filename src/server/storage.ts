import "server-only";
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { AwsClient } from "aws4fetch";

/**
 * Attachment storage: the local `uploads` directory by default, or any S3-compatible
 * bucket when S3_BUCKET is set. Keys written to S3 are prefixed with `s3:` so files
 * uploaded before switching backends keep working.
 */
type Stored = { body: ReadableStream<Uint8Array>; size?: number };

const uploadDir = () => path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), "uploads"));

function localPath(key: string) {
  const root = uploadDir();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error("Invalid storage key");
  return full;
}

let s3: { client: AwsClient; url: (key: string) => string } | null | undefined;

function s3Client() {
  if (s3 !== undefined) return s3;
  const bucket = process.env.S3_BUCKET;
  if (!bucket) return (s3 = null);
  const region = process.env.S3_REGION || "us-east-1";
  const endpoint = (process.env.S3_ENDPOINT || `https://s3.${region}.amazonaws.com`).replace(/\/+$/, "");
  const pathStyle = process.env.S3_FORCE_PATH_STYLE !== "false";
  const client = new AwsClient({
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
    region,
    service: "s3",
  });
  const encode = (key: string) => key.split("/").map(encodeURIComponent).join("/");
  const url = (key: string) => {
    if (pathStyle) return `${endpoint}/${bucket}/${encode(key)}`;
    const u = new URL(endpoint);
    return `${u.protocol}//${bucket}.${u.host}/${encode(key)}`;
  };
  return (s3 = { client, url });
}

export const storageBackend = () => (s3Client() ? "s3" : "local");

export async function putObject(key: string, data: Uint8Array<ArrayBuffer>, contentType: string): Promise<string> {
  const remote = s3Client();
  if (remote) {
    const res = await remote.client.fetch(remote.url(key), {
      method: "PUT",
      body: data,
      headers: { "content-type": contentType, "content-length": String(data.byteLength) },
    });
    if (!res.ok) throw new Error(`S3 upload failed: HTTP ${res.status} ${await res.text().catch(() => "")}`);
    return `s3:${key}`;
  }
  const file = localPath(key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  return key;
}

export async function getObject(storageKey: string): Promise<Stored> {
  if (storageKey.startsWith("s3:")) {
    const remote = s3Client();
    if (!remote) throw new Error("File is stored in S3 but S3 is not configured");
    const res = await remote.client.fetch(remote.url(storageKey.slice(3)));
    if (!res.ok || !res.body) throw new Error(`S3 download failed: HTTP ${res.status}`);
    return { body: res.body, size: Number(res.headers.get("content-length")) || undefined };
  }
  const file = localPath(storageKey);
  const { size } = await stat(file);
  return { body: Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>, size };
}

export async function deleteObject(storageKey: string) {
  if (storageKey.startsWith("s3:")) {
    const remote = s3Client();
    if (remote) await remote.client.fetch(remote.url(storageKey.slice(3)), { method: "DELETE" });
    return;
  }
  await rm(localPath(storageKey), { force: true });
}
