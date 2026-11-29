import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { normalizeAccessMode } from "../src/server/api-key-scope.ts";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { isCookieSecure, validateCsrfRequest } from "../src/server/csrf.ts";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { createLoginRateLimiter, extractClientIp } from "../src/server/login-rate-limit.ts";

describe("H2 extractClientIp", () => {
  it("uses X-Real-IP or rightmost X-Forwarded-For in default single-proxy mode", () => {
    const h1 = new Headers({
      "x-forwarded-for": "198.51.100.99, 203.0.113.10",
      "x-real-ip": "203.0.113.10",
    });
    assert.equal(extractClientIp(h1, {}), "203.0.113.10");

    const h2 = new Headers({
      "x-forwarded-for": "198.51.100.99, 203.0.113.20",
    });
    assert.equal(extractClientIp(h2, {}), "203.0.113.20");
  });

  it("returns unknown when TRUSTED_PROXY is disabled", () => {
    const h = new Headers({
      "x-forwarded-for": "203.0.113.10",
      "x-real-ip": "203.0.113.10",
    });
    assert.equal(extractClientIp(h, { TRUSTED_PROXY: "false" }), "unknown");
    assert.equal(extractClientIp(h, { TRUSTED_PROXY: "0" }), "unknown");
    assert.equal(extractClientIp(h, { TRUSTED_PROXY: "off" }), "unknown");
  });

  it("walks X-Forwarded-For right-to-left skipping trusted IP/CIDR hops", () => {
    const h = new Headers({
      "x-forwarded-for": "8.8.8.8, 198.51.100.42, 10.1.2.3, 172.16.5.4",
    });
    assert.equal(extractClientIp(h, { TRUSTED_PROXY: "10.0.0.0/8, 172.16.0.0/12" }), "198.51.100.42");

    const h6 = new Headers({
      "x-forwarded-for": "2001:db8::5, fd00::1",
    });
    assert.equal(extractClientIp(h6, { TRUSTED_PROXY: "fc00::/7" }), "2001:db8::5");
  });

  it("supports numeric trusted hop count", () => {
    const h = new Headers({
      "x-forwarded-for": "198.51.100.1, 203.0.113.7, 10.0.0.2",
    });
    assert.equal(extractClientIp(h, { TRUSTED_PROXY: "2" }), "203.0.113.7");
  });
});

describe("H2 login rate limiter pure username bucket", () => {
  it("blocks after 20 failures on same username across rotating IPs and clears on success", () => {
    const limiter = createLoginRateLimiter();
    const t0 = 5_000_000;
    for (let i = 0; i < 19; i++) {
      const r = limiter.recordFailure(`10.10.0.${i}`, i % 2 === 0 ? "TargetUser" : "targetuser", t0 + i * 10);
      assert.equal(r.allowed, true);
    }
    const blocked = limiter.recordFailure("10.10.0.99", "TARGETUSER", t0 + 500);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds > 0);
    assert.equal(limiter.check("10.10.0.200", "targetuser", t0 + 600).allowed, false);
    assert.equal(limiter.check("10.10.0.200", "otheruser", t0 + 600).allowed, true);

    limiter.clearFailures("10.10.0.200", "TargetUser");
    assert.equal(limiter.check("10.10.0.200", "targetuser", t0 + 700).allowed, true);
  });
});

describe("M3 normalizeAccessMode", () => {
  it("fails closed to read_only on unknown or missing values", () => {
    assert.equal(normalizeAccessMode("read_only"), "read_only");
    assert.equal(normalizeAccessMode("standard"), "standard");
    assert.equal(normalizeAccessMode("full"), "full");
    assert.equal(normalizeAccessMode("admin"), "read_only");
    assert.equal(normalizeAccessMode(""), "read_only");
    assert.equal(normalizeAccessMode(null), "read_only");
    assert.equal(normalizeAccessMode(undefined), "read_only");
  });
});

describe("M6 isCookieSecure", () => {
  it("derives secure flag from APP_URL HTTPS unless explicitly overridden", () => {
    assert.equal(isCookieSecure({ APP_URL: "https://engdeck.yulin911.com" }), true);
    assert.equal(isCookieSecure({ APP_URL: "https://engdeck.yulin911.com", COOKIE_SECURE: "" }), true);
    assert.equal(isCookieSecure({ APP_URL: "https://engdeck.yulin911.com", COOKIE_SECURE: "false" }), false);
    assert.equal(isCookieSecure({ APP_URL: "http://localhost:4317" }), false);
    assert.equal(isCookieSecure({ APP_URL: "http://localhost:4317", COOKIE_SECURE: "true" }), true);
  });
});

describe("M2 validateCsrfRequest", () => {
  const env = { APP_URL: "https://engdeck.yulin911.com" };

  it("allows safe methods and Bearer API key requests", () => {
    assert.equal(validateCsrfRequest({ method: "GET", headers: new Headers() }, env), null);
    assert.equal(
      validateCsrfRequest(
        {
          method: "POST",
          url: "https://engdeck.yulin911.com/api/v1/tasks",
          headers: new Headers({
            authorization: "Bearer pj_test_key",
            origin: "https://evil.example",
            "content-type": "application/json",
          }),
        },
        env,
      ),
      null,
    );
  });

  it("blocks cross-site Sec-Fetch-Site, mismatched Origin, and missing headers on cookie requests", () => {
    assert.ok(
      validateCsrfRequest(
        {
          method: "POST",
          url: "https://engdeck.yulin911.com/api/v1/tasks",
          headers: new Headers({
            cookie: "pj_session=tok",
            "sec-fetch-site": "cross-site",
            origin: "https://engdeck.yulin911.com",
            "content-type": "application/json",
          }),
        },
        env,
      ),
    );
    assert.ok(
      validateCsrfRequest(
        {
          method: "POST",
          url: "https://engdeck.yulin911.com/api/v1/tasks",
          headers: new Headers({
            cookie: "pj_session=tok",
            "sec-fetch-site": "same-site",
            origin: "https://sub.engdeck.yulin911.com",
            "content-type": "application/json",
          }),
        },
        env,
      ),
    );
    assert.ok(
      validateCsrfRequest(
        {
          method: "POST",
          url: "https://engdeck.yulin911.com/api/v1/tasks",
          headers: new Headers({
            cookie: "pj_session=tok",
            "content-type": "application/json",
          }),
        },
        env,
      ),
    );
  });

  it("validates Content-Type for JSON, multipart upload routes, and empty-body mutations", () => {
    assert.equal(
      validateCsrfRequest(
        {
          method: "POST",
          url: "https://engdeck.yulin911.com/api/v1/tasks",
          headers: new Headers({
            cookie: "pj_session=tok",
            origin: "https://engdeck.yulin911.com",
            "sec-fetch-site": "same-origin",
            "content-type": "application/json; charset=utf-8",
          }),
        },
        env,
      ),
      null,
    );
    assert.equal(
      validateCsrfRequest(
        {
          method: "POST",
          url: "https://engdeck.yulin911.com/api/v1/auth/logout",
          headers: new Headers({
            cookie: "pj_session=tok",
            origin: "https://engdeck.yulin911.com",
            "sec-fetch-site": "same-origin",
          }),
        },
        env,
      ),
      null,
    );
    assert.equal(
      validateCsrfRequest(
        {
          method: "POST",
          url: "https://engdeck.yulin911.com/api/v1/tasks/PJ-1/attachments",
          headers: new Headers({
            cookie: "pj_session=tok",
            origin: "https://engdeck.yulin911.com",
            "content-type": "multipart/form-data; boundary=----abc",
          }),
        },
        env,
      ),
      null,
    );
    assert.ok(
      validateCsrfRequest(
        {
          method: "POST",
          url: "https://engdeck.yulin911.com/api/v1/tasks",
          headers: new Headers({
            cookie: "pj_session=tok",
            origin: "https://engdeck.yulin911.com",
            "content-type": "application/x-www-form-urlencoded",
          }),
        },
        env,
      ),
    );
    assert.ok(
      validateCsrfRequest(
        {
          method: "POST",
          url: "https://engdeck.yulin911.com/api/v1/tasks",
          headers: new Headers({
            cookie: "pj_session=tok",
            origin: "https://engdeck.yulin911.com",
            "content-type": "multipart/form-data; boundary=----abc",
          }),
        },
        env,
      ),
    );
    assert.ok(
      validateCsrfRequest(
        {
          method: "POST",
          url: "https://engdeck.yulin911.com/api/v1/tasks",
          headers: new Headers({
            cookie: "pj_session=tok",
            origin: "https://engdeck.yulin911.com",
            "content-length": "25",
          }),
        },
        env,
      ),
    );
  });
});
