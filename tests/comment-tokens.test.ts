import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { dedupeCommentNotificationRecipients, deserializeCommentDoc, detectTriggerToken, extractMentionUsernames, formatCommentExcerpt, insertTextAtRange, parseCommentTokens, serializeCommentDoc } from "../src/lib/comment-tokens.ts";

test("parseCommentTokens parses mentions, explicit task links, and bare task keys while ignoring emails and URLs", () => {
  const input =
    "请 @alice.chen 和@bob 核对 [ENG-21 专业分工](/tasks/ENG-21) 与 PJ-12，邮件 a@b.com 和链接 https://engdeck.example.com/tasks/PJ-99?x=@foo 不拆。";
  const tokens = parseCommentTokens(input);

  assert.deepEqual(
    tokens.filter((t) => t.kind !== "text"),
    [
      { kind: "mention", username: "alice.chen", raw: "@alice.chen" },
      { kind: "mention", username: "bob", raw: "@bob" },
      { kind: "task_link", key: "ENG-21", label: "ENG-21 专业分工", raw: "[ENG-21 专业分工](/tasks/ENG-21)" },
      { kind: "task_link", key: "PJ-12", label: "PJ-12", raw: "PJ-12" },
    ],
  );
  assert.deepEqual(extractMentionUsernames(input), ["alice.chen", "bob"]);
});

test("extractMentionUsernames deduplicates case-insensitively and strips trailing period", () => {
  assert.deepEqual(extractMentionUsernames("Hi @Admin, check with @admin. Also @zhang_wei."), [
    "Admin",
    "zhang_wei",
  ]);
});

test("detectTriggerToken detects @ and # triggers cleanly without false positives", () => {
  assert.deepEqual(detectTriggerToken("请 @ali", 6), { trigger: "@", start: 2, query: "ali" });
  assert.deepEqual(detectTriggerToken("关联 #ENG", 7), { trigger: "#", start: 3, query: "ENG" });
  assert.equal(detectTriggerToken("a@b", 3), null);
  assert.equal(detectTriggerToken("请 @alice 核对", 11), null);
});

test("insertTextAtRange replaces active trigger range cleanly", () => {
  const res = insertTextAtRange("请 @ali 核对", 2, 6, "@alice.chen ");
  assert.equal(res.next, "请 @alice.chen  核对");
  assert.equal(res.cursor, 14);
});

test("dedupeCommentNotificationRecipients applies mentioned > replied > commented priority and excludes actor", () => {
  const res = dedupeCommentNotificationRecipients({
    actorId: 1,
    mentionedUserIds: [1, 2, 3, 2],
    replyAuthorId: 3,
    watcherIds: [1, 2, 3, 4, null],
  });
  assert.deepEqual(res, {
    mentioned: [2, 3],
    replied: [],
    commented: [4],
  });

  const res2 = dedupeCommentNotificationRecipients({
    actorId: 1,
    mentionedUserIds: [5],
    replyAuthorId: 3,
    watcherIds: [3, 4],
  });
  assert.deepEqual(res2, {
    mentioned: [5],
    replied: [3],
    commented: [4],
  });
});

test("formatCommentExcerpt strips markdown task link syntax cleanly", () => {
  assert.equal(
    formatCommentExcerpt("请 @bob\n核对 [PJ-12 接口确认](/tasks/PJ-12) 🚀", 60),
    "请 @bob 核对 PJ-12 接口确认 🚀",
  );
});

test("deserializeCommentDoc and serializeCommentDoc round-trip mentions, task links, and multiline text", () => {
  const raw = "请 @alice.chen 核对 [PJ-12 接口确认](/tasks/PJ-12)\n以及 ENG-21";
  const doc = deserializeCommentDoc(raw, [{ username: "alice.chen", displayName: "陈爱丽丝" }]);
  assert.equal(doc.content?.length, 2);
  assert.equal(doc.content?.[0]?.content?.[1]?.attrs?.displayName, "陈爱丽丝");
  assert.equal(serializeCommentDoc(doc), raw);
});

test("detectTriggerToken stops at NUL boundary from inline atomic nodes", () => {
  assert.deepEqual(detectTriggerToken("\0 @bo", 5), { trigger: "@", start: 2, query: "bo" });
  assert.deepEqual(detectTriggerToken("\0#PJ", 4), { trigger: "#", start: 1, query: "PJ" });
});
