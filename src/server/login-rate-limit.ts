// shortcut: in-memory per-instance rate limit, move to Postgres or reverse proxy when running multiple replicas

const WINDOW_MS = 15 * 60 * 1000;
const MAX_USER_IP_FAILURES = 10;
const MAX_IP_FAILURES = 30;
const MAX_ENTRIES = 5000;

type Bucket = {
  count: number;
  resetAt: number;
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

export function createLoginRateLimiter() {
  const buckets = new Map<string, Bucket>();

  const userKey = (ip: string, username: string) => `u:${ip}:${username.trim().toLowerCase()}`;
  const ipKey = (ip: string) => `ip:${ip}`;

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
    const uEntry = getActive(userKey(ip, username), now);
    const iEntry = getActive(ipKey(ip), now);

    let retryMs = 0;
    if (uEntry && uEntry.count >= MAX_USER_IP_FAILURES) {
      retryMs = Math.max(retryMs, uEntry.resetAt - now);
    }
    if (iEntry && iEntry.count >= MAX_IP_FAILURES) {
      retryMs = Math.max(retryMs, iEntry.resetAt - now);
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
    increment(userKey(ip, username), now);
    increment(ipKey(ip), now);
    return check(ip, username, now);
  }

  function clearFailures(ip: string, username: string): void {
    buckets.delete(userKey(ip, username));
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
