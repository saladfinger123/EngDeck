import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { buildLatestProgressPatch, normalizeLatestProgressSummary } from "../src/lib/task-progress.ts";

test("normalizeLatestProgressSummary trims text and maps blank values to null", () => {
  assert.equal(normalizeLatestProgressSummary("  已完成分区标注  "), "已完成分区标注");
  assert.equal(normalizeLatestProgressSummary("   "), null);
  assert.equal(normalizeLatestProgressSummary(""), null);
  assert.equal(normalizeLatestProgressSummary(null), null);
  assert.equal(normalizeLatestProgressSummary(undefined), null);
});

test("buildLatestProgressPatch sets summary and timestamp or clears both", () => {
  const fixed = new Date("2026-12-05T18:00:00.000Z");
  assert.deepEqual(buildLatestProgressPatch("  待运行放行 ", fixed), {
    latestProgressSummary: "待运行放行",
    latestProgressAt: fixed,
  });
  assert.deepEqual(buildLatestProgressPatch("   ", fixed), {
    latestProgressSummary: null,
    latestProgressAt: null,
  });
  assert.deepEqual(buildLatestProgressPatch(null, fixed), {
    latestProgressSummary: null,
    latestProgressAt: null,
  });
});
