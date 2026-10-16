import { requireActor } from "@/server/auth";
import { intParam, noContent, route } from "@/server/http";
import { deleteAttachment, openAttachment } from "@/server/services/attachments";

const INLINE = /^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/plain)$/;

export const GET = route<{ id: string }>(async (req, { id }) => {
  const actor = await requireActor();
  const file = await openAttachment(actor, intParam(id));
  const inline = req.nextUrl.searchParams.get("download") !== "1" && INLINE.test(file.mimeType);
  const headers = new Headers({
    "content-type": file.mimeType,
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    "cache-control": "private, max-age=300",
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox",
  });
  if (file.size) headers.set("content-length", String(file.size));
  return new Response(file.body, { headers });
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  const actor = await requireActor();
  await deleteAttachment(actor, intParam(id));
  return noContent();
});
