import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { MAX_TASK_DEPTH, bulkUpdateTasksInput, exceedsTaskDepth } from "../src/server/task-excel-utils.ts";

test("MAX_TASK_DEPTH equals 3", () => {
  assert.equal(MAX_TASK_DEPTH, 3);
});

test("exceedsTaskDepth enforces ancestor + 1 + descendant <= 3", () => {
  assert.equal(exceedsTaskDepth(1, 0), false);
  assert.equal(exceedsTaskDepth(2, 0), false);
  assert.equal(exceedsTaskDepth(3, 0), true);
  assert.equal(exceedsTaskDepth(1, 1), false);
  assert.equal(exceedsTaskDepth(2, 1), true);
  assert.equal(exceedsTaskDepth(1, 2), true);
});

test("bulkUpdateTasksInput validates parentId updates", () => {
  const withParent = bulkUpdateTasksInput.safeParse({ taskIds: [1, 2], parentId: 10 });
  assert.equal(withParent.success, true);

  const promoted = bulkUpdateTasksInput.safeParse({ taskIds: [1], parentId: null });
  assert.equal(promoted.success, true);

  const empty = bulkUpdateTasksInput.safeParse({ taskIds: [1] });
  assert.equal(empty.success, false);
});
