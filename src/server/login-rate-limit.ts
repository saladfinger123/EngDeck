// shortcut: in-memory per-instance rate limit, move to Postgres or reverse proxy when running multiple replicas
import { isIP } from "node:net";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_USER_IP_FAILURES = 10;
const MAX_IP_FAILURES = 30;
const MAX_USER_FAILURES = 20;
const MAX_ENTRIES = 5000;

type Bucket = {
  count: number;
  resetAt: number;
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

function parseIpv4(ip: string): bigint | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let val = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    val = (val << 8n) | BigInt(n);
  }
  return val;
}

function parseIpv6(ip: string): bigint | null {
  let addr = ip.toLowerCase();
  const zoneIdx = addr.indexOf("%");
  if (zoneIdx !== -1) addr = addr.slice(0, zoneIdx);
  if (addr.includes(".")) {
    const lastColon = addr.lastIndexOf(":");
    if (lastColon === -1) return null;
    const v4 = parseIpv4(addr.slice(lastColon + 1));
    if (v4 === null) return null;
    const hi = Number((v4 >> 16n) & 0xffffn).toString(16);
    const lo = Number(v4 & 0xffffn).toString(16);
    addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;
  const groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  if (groups.length !== 8) return null;
  let val = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    val = (val << 16n) | BigInt(parseInt(g, 16));
  }
  return val;
}

function normalizeIp(raw: string): { family: 4 | 6; value: bigint } | null {
  const trimmed = raw.trim();
  const kind = isIP(trimmed);
  if (kind === 4) {
    const v = parseIpv4(trimmed);
    return v === null ? null : { family: 4, value: v };
  }
  if (kind === 6) {
    const v = parseIpv6(trimmed);
    if (v === null) return null;
    if (v >> 32n === 0xffffn) {
      return { family: 4, value: v & 0xffffffffn };
    }
    return { family: 6, value: v };
  }
  return null;
}

function ipMatchesRule(ip: string, rule: string): boolean {
  const parsed = normalizeIp(ip);
  if (!parsed) return false;
  const [netRaw, prefixRaw] = rule.split("/");
  const base = normalizeIp(netRaw ?? "");
  if (!base || base.family !== parsed.family) return false;
  const bits = parsed.family === 4 ? 32 : 128;
  const prefix = prefixRaw === undefined ? bits : Number.parseInt(prefixRaw, 10);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) return false;
  if (prefix === 0) return true;
  const shift = BigInt(bits - prefix);
  return (parsed.value >> shift) === (base.value >> shift);
}

export function extractClientIp(
  headers: Pick<Headers, "get">,
  env: Record<string, string | undefined> = process.env,
): string {
  const trusted = env.TRUSTED_PROXY?.trim();
  if (trusted && /^(false|0|off|none)$/i.test(trusted)) {
    return "unknown";
  }

  const xff = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => isIP(s) !== 0);
  const realRaw = headers.get("x-real-ip")?.trim() ?? "";
  const realIp = isIP(realRaw) !== 0 ? realRaw : "";

  if (trusted && (trusted.includes(".") || trusted.includes(":") || trusted.includes("/"))) {
    const rules = trusted.split(",").map((r) => r.trim()).filter(Boolean);
    for (let i = xff.length - 1; i >= 0; i--) {
      if (!rules.some((rule) => ipMatchesRule(xff[i], rule))) {
        return xff[i];
      }
    }
    if (realIp && !rules.some((rule) => ipMatchesRule(realIp, rule))) {
      return realIp;
    }
    return "unknown";
  }

  if (trusted && /^\d+$/.test(trusted)) {
    const hops = Number.parseInt(trusted, 10);
    if (hops <= 0) return "unknown";
    if (xff.length > 0) return xff[Math.max(0, xff.length - hops)];
    return realIp || "unknown";
  }

  // Default single reverse-proxy setup (Nginx sets X-Real-IP=$remote_addr and appends to XFF).
  return realIp || xff[xff.length - 1] || "unknown";
}

export function createLoginRateLimiter() {
  const buckets = new Map<string, Bucket>();

  const userKey = (ip: string, username: string) => `u:${ip}:${username.trim().toLowerCase()}`;
  const ipKey = (ip: string) => `ip:${ip}`;
  const accountKey = (username: string) => `acct:${username.trim().toLowerCase()}`;

  function pruneExpired(now: number) {
    for (const [k, v] of buckets) {
      if (now >= v.resetAt) buckets.delete(k);
    }
  }

  function setBounded(key: string, value: Bucket, now: number) {
    if (buckets.has(key)) {
      // Refresh insertion order
      buckets.delete(key);
    } else if (buckets.size >= MAX_ENTRIES) {
      pruneExpired(now);
      while (buckets.size >= MAX_ENTRIES) {
        const oldest = buckets.keys().next().value;
        if (oldest === undefined) break;
        buckets.delete(oldest);
      }
    }
    buckets.set(key, value);
  }

  function getActive(key: string, now: number): Bucket | null {
    const entry = buckets.get(key);
    if (!entry) return null;
    if (now >= entry.resetAt) {
      buckets.delete(key);
      return null;
    }
    return entry;
  }

  function check(ip: string, username: string, now = Date.now()): RateLimitResult {
    const knownIp = ip !== "unknown";
    const uEntry = knownIp ? getActive(userKey(ip, username), now) : null;
    const iEntry = knownIp ? getActive(ipKey(ip), now) : null;
    const trimmedUser = username.trim();
    const aEntry = trimmedUser ? getActive(accountKey(trimmedUser), now) : null;

    let retryMs = 0;
    if (uEntry && uEntry.count >= MAX_USER_IP_FAILURES) {
      retryMs = Math.max(retryMs, uEntry.resetAt - now);
    }
    if (iEntry && iEntry.count >= MAX_IP_FAILURES) {
      retryMs = Math.max(retryMs, iEntry.resetAt - now);
    }
    if (aEntry && aEntry.count >= MAX_USER_FAILURES) {
      retryMs = Math.max(retryMs, aEntry.resetAt - now);
    }

    if (retryMs > 0) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)) };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  function increment(key: string, now: number) {
    const existing = getActive(key, now);
    if (existing) {
      setBounded(key, { count: existing.count + 1, resetAt: existing.resetAt }, now);
    } else {
      setBounded(key, { count: 1, resetAt: now + WINDOW_MS }, now);
    }
  }

  function recordFailure(ip: string, username: string, now = Date.now()): RateLimitResult {
    if (ip !== "unknown") {
      increment(userKey(ip, username), now);
      increment(ipKey(ip), now);
    }
    const trimmedUser = username.trim();
    if (trimmedUser) {
      increment(accountKey(trimmedUser), now);
    }
    return check(ip, username, now);
  }

  function clearFailures(ip: string, username: string): void {
    if (ip !== "unknown") {
      buckets.delete(userKey(ip, username));
    }
    const trimmedUser = username.trim();
    if (trimmedUser) {
      buckets.delete(accountKey(trimmedUser));
    }
  }

  return {
    check,
    recordFailure,
    clearFailures,
    get size() {
      return buckets.size;
    },
  };
}

const defaultLimiter = createLoginRateLimiter();

export const checkLoginRateLimit = (ip: string, username: string, now?: number) =>
  defaultLimiter.check(ip, username, now);

export const recordLoginFailure = (ip: string, username: string, now?: number) =>
  defaultLimiter.recordFailure(ip, username, now);

export const clearLoginFailures = (ip: string, username: string) =>
  defaultLimiter.clearFailures(ip, username);
