import dnsPromises from "node:dns/promises";
import net from "node:net";

function isPrivateIpv4Bytes(a: number, b: number): boolean {
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a >= 224) return true; // 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved)
  return false;
}

function parseIpv4Bytes(ip: string): [number, number, number, number] | null {
  if (!net.isIPv4(ip)) return null;
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4) return null;
  return [parts[0], parts[1], parts[2], parts[3]];
}

function parseIpv6Groups(ip: string): Uint16Array | null {
  if (!net.isIPv6(ip)) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4Bytes(tok);
        if (!v4) return null;
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else {
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };

  const left = parseSide(halves[0]);
  if (!left) return null;
  const right = halves.length === 2 ? parseSide(halves[1]) : [];
  if (!right) return null;

  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 1) return null;

  const groups = new Uint16Array(8);
  let idx = 0;
  for (const g of left) groups[idx++] = g;
  idx += missing;
  for (const g of right) groups[idx++] = g;
  return groups;
}

/** Returns true if `ip` is a loopback, private, CGNAT, link-local, multicast, or reserved address. */
export function isPrivateIp(ip: string): boolean {
  let clean = ip.trim();
  if (clean.startsWith("[") && clean.endsWith("]")) {
    clean = clean.slice(1, -1);
  }
  const zoneIdx = clean.indexOf("%");
  if (zoneIdx !== -1) {
    clean = clean.slice(0, zoneIdx);
  }

  const v4 = parseIpv4Bytes(clean);
  if (v4) {
    return isPrivateIpv4Bytes(v4[0], v4[1]);
  }

  const g = parseIpv6Groups(clean);
  if (!g) return false;

  // ::/96 (unspecified ::, loopback ::1, and IPv4-compatible IPv6 ::a.b.c.d / ::xxxx:xxxx)
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    if (g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
    return isPrivateIpv4Bytes(g[6] >> 8, g[6] & 0xff);
  }

  // fc00::/7 (unique local)
  if ((g[0] & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (link-local)
  if ((g[0] & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (multicast)
  if ((g[0] & 0xff00) === 0xff00) return true;

  // IPv4-mapped IPv6 ::ffff:0:0/96 (both ::ffff:a.b.c.d and ::ffff:xxxx:xxxx)
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
    return isPrivateIpv4Bytes(g[6] >> 8, g[6] & 0xff);
  }

  // IPv4-translated IPv6 ::ffff:0:0:0/96
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) {
    return isPrivateIpv4Bytes(g[6] >> 8, g[6] & 0xff);
  }

  // Deprecated site-local fec0::/10
  if ((g[0] & 0xffc0) === 0xfec0) return true;

  // Discard-only prefix 100::/64
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;

  // NAT64 well-known prefix 64:ff9b::/96
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    return isPrivateIpv4Bytes(g[6] >> 8, g[6] & 0xff);
  }

  // NAT64 local-use prefix 64:ff9b:1::/48
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0x0001) {
    return true;
  }

  // 6to4 2002::/16 (embedded IPv4 in g[1..2])
  if (g[0] === 0x2002) {
    return isPrivateIpv4Bytes(g[1] >> 8, g[1] & 0xff);
  }

  // Teredo 2001::/32 (client IPv4 in g[6..7] bitwise inverted)
  if (g[0] === 0x2001 && g[1] === 0) {
    return isPrivateIpv4Bytes((g[6] >> 8) ^ 0xff, (g[6] & 0xff) ^ 0xff);
  }

  return false;
}

function normalizeHost(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
}

/** Checks `WEBHOOK_ALLOW_PRIVATE_HOSTS` (comma-separated hostnames/IPs or `*`). */
export function isPrivateHostAllowed(hostname: string): boolean {
  const raw = process.env.WEBHOOK_ALLOW_PRIVATE_HOSTS;
  if (!raw) return false;
  const host = normalizeHost(hostname);
  if (!host) return false;
  const entries = raw
    .split(",")
    .map((entry) => normalizeHost(entry))
    .filter(Boolean);
  return entries.includes("*") || entries.includes(host);
}

/** Validates webhook URL syntax and rejects disallowed local/private/metadata hosts. */
export function isWebhookUrlSyntaxAllowed(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if (u.username || u.password) return false;

  const host = normalizeHost(u.hostname);
  if (!host) return false;
  if (isPrivateHostAllowed(host)) return true;

  if (host === "localhost" || host.endsWith(".localhost")) return false;
  if (host === "metadata.google.internal" || host.endsWith(".metadata.google.internal")) return false;
  if (isPrivateIp(host)) return false;

  return true;
}

export type SafeWebhookAddress = {
  url: URL;
  address: string;
  family: 4 | 6;
  addresses: { address: string; family: 4 | 6 }[];
};

/** Resolves a webhook URL via DNS and rejects if any returned address is private/disallowed. */
export async function resolveSafeWebhookAddress(raw: string): Promise<SafeWebhookAddress> {
  if (!isWebhookUrlSyntaxAllowed(raw)) {
    throw new Error("Webhook URL is not allowed");
  }
  const url = new URL(raw);
  const host = normalizeHost(url.hostname);
  const records = await dnsPromises.lookup(host, { all: true });
  if (!records.length) {
    throw new Error("Webhook host did not resolve to any address");
  }
  if (!isPrivateHostAllowed(host) && records.some((r) => isPrivateIp(r.address))) {
    throw new Error("Webhook URL resolves to a disallowed private address");
  }
  const addresses = records.map((r) => ({
    address: r.address,
    family: (r.family === 6 ? 6 : 4) as 4 | 6,
  }));
  return {
    url,
    address: addresses[0].address,
    family: addresses[0].family,
    addresses,
  };
}
