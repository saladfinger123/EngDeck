import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { SELECT_COL_WIDTH, clampColumnWidth, computeMaximizeTitleWidths, defaultColumnWidth, maxColumnWidth, minColumnWidth } from "../src/app/(app)/projects/[key]/column-widths.ts";

test("computeMaximizeTitleWidths fits non-title columns and assigns remainder to title", () => {
  const widths = computeMaximizeTitleWidths({
    visibleIds: ["key", "title", "status", "priority", "assignee", "due", "followUp"],
    containerWidth: 1200,
    measuredWidths: {
      key: 95,
      status: 112,
      priority: 98,
      assignee: 132,
      due: 105,
      followUp: 105,
    },
  });

  assert.deepEqual(widths, {
    key: 95,
    status: 112,
    priority: 98,
    assignee: 132,
    due: 105,
    followUp: 105,
    title: 1200 - (SELECT_COL_WIDTH + 95 + 112 + 98 + 132 + 105 + 105),
  });
});

test("computeMaximizeTitleWidths expands title beyond 960 on wide viewports", () => {
  const widths = computeMaximizeTitleWidths({
    visibleIds: ["key", "title", "status", "due"],
    containerWidth: 1900,
    measuredWidths: {
      key: 100,
      status: 110,
      due: 104,
    },
  });

  assert.equal(widths.title, 1900 - (SELECT_COL_WIDTH + 100 + 110 + 104));
  assert.ok(widths.title > 960);
  assert.ok(widths.title <= maxColumnWidth("title"));
});

test("computeMaximizeTitleWidths clamps title to min width on narrow viewports", () => {
  const widths = computeMaximizeTitleWidths({
    visibleIds: ["key", "title", "status", "priority", "assignee", "due", "followUp"],
    containerWidth: 680,
    measuredWidths: {
      key: 100,
      status: 130,
      priority: 120,
      assignee: 160,
      due: 120,
      followUp: 120,
    },
  });

  assert.equal(widths.title, minColumnWidth("title"));
});

test("computeMaximizeTitleWidths falls back to defaults and clamps extreme measurements", () => {
  const widths = computeMaximizeTitleWidths({
    visibleIds: ["key", "title", "status", "assignee"],
    containerWidth: 1100,
    measuredWidths: {
      key: 40,
      status: Number.NaN,
      assignee: 999,
    },
  });

  assert.equal(widths.key, minColumnWidth("key"));
  assert.equal(widths.status, defaultColumnWidth("status"));
  assert.equal(widths.assignee, maxColumnWidth("assignee"));
  assert.equal(widths.title, clampColumnWidth("title", 1100 - (SELECT_COL_WIDTH + widths.key + widths.status + widths.assignee)));
});

test("computeMaximizeTitleWidths handles title-only view", () => {
  const widths = computeMaximizeTitleWidths({
    visibleIds: ["title"],
    containerWidth: 1000,
    measuredWidths: {},
  });

  assert.deepEqual(widths, {
    title: 1000 - SELECT_COL_WIDTH,
  });
});
