import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { buildInviteMessage, buildLoginUrl, generateTemporaryPassword, sanitizePrefillUsername } from "../src/lib/user-invite.ts";

describe("user-invite helpers", () => {
  it("generates strong readable temporary passwords without ambiguous characters", () => {
    for (let i = 0; i < 20; i++) {
      const pw = generateTemporaryPassword(12);
      assert.equal(pw.length, 12);
      assert.match(pw, /[A-Z]/);
      assert.match(pw, /[a-z]/);
      assert.match(pw, /[0-9]/);
      assert.equal(/[0Oo1lI]/.test(pw), false);
    }
    assert.equal(generateTemporaryPassword(4).length, 8);
  });

  it("sanitizes prefill usernames and encodes login URLs without passwords", () => {
    assert.equal(sanitizePrefillUsername(" alex.chen "), "alex.chen");
    assert.equal(sanitizePrefillUsername("user.name-1_a"), "user.name-1_a");
    assert.equal(sanitizePrefillUsername("bad user!"), "");
    assert.equal(sanitizePrefillUsername(null), "");
    assert.equal(buildLoginUrl("https://engdeck.example.com/", "alex.chen"), "https://engdeck.example.com/login?username=alex.chen");
    assert.equal(buildLoginUrl("https://engdeck.example.com", ""), "https://engdeck.example.com/login");
  });

  it("formats localized invite messages for create, reset, and link-only modes", () => {
    const zhCreate = buildInviteMessage({
      displayName: "陈明",
      username: "alex.chen",
      password: "Xk9mP2vQ7nR4",
      origin: "https://engdeck.example.com",
      locale: "zh-CN",
    });
    assert.match(zhCreate, /【EngDeck 账号邀请】/);
    assert.match(zhCreate, /https:\/\/engdeck\.example\.com\/login\?username=alex\.chen/);
    assert.match(zhCreate, /初始密码：Xk9mP2vQ7nR4/);

    const zhReset = buildInviteMessage({
      displayName: "陈明",
      username: "alex.chen",
      password: "Xk9mP2vQ7nR4",
      origin: "https://engdeck.example.com",
      locale: "zh-CN",
      isPasswordReset: true,
    });
    assert.match(zhReset, /【EngDeck 登录信息】/);
    assert.match(zhReset, /临时密码：Xk9mP2vQ7nR4/);

    const enLinkOnly = buildInviteMessage({
      displayName: "Alex Chen",
      username: "alex.chen",
      origin: "https://engdeck.example.com",
      locale: "en",
    });
    assert.match(enLinkOnly, /\[EngDeck Sign-In Guide\]/);
    assert.match(enLinkOnly, /Username: alex.chen/);
    assert.equal(/password/i.test(enLinkOnly), false);
  });
});
