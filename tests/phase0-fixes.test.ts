import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { initials } from "../src/lib/labels.ts";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { markdownToTiptap, sanitizeLinkHref } from "../src/lib/markdown.ts";

describe("initials", () => {
  it("renders role titles ending in 管理员 cleanly", () => {
    assert.equal(initials("管理员"), "管理");
    assert.equal(initials("超级管理员"), "管理");
    assert.equal(initials("张小明"), "小明");
    assert.equal(initials("John Doe"), "JD");
  });
});

describe("markdownToTiptap & sanitizeLinkHref", () => {
  it("parses bold headings and bullet lists into TipTap JSON", () => {
    const doc = markdownToTiptap("**Digest O3**\n- Item A\n- [ok](https://example.com)");
    assert.equal(doc.type, "doc");
    assert.equal(doc.content[0]?.type, "paragraph");
    assert.equal(doc.content[0]?.content?.[0]?.marks?.[0]?.type, "bold");
    assert.equal(doc.content[1]?.type, "bulletList");
    assert.equal(doc.content[1]?.content?.length, 2);
  });

  it("blocks unsafe link protocols", () => {
    assert.equal(sanitizeLinkHref("javascript:alert(1)"), null);
    assert.equal(sanitizeLinkHref("//evil.test"), null);
    assert.equal(sanitizeLinkHref("https://engdeck.example.com/tasks/PJ-2"), "https://engdeck.example.com/tasks/PJ-2");
  });
});
