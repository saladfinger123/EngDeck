import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { hasUserDeleteImpact, matchesDeleteConfirmation } from "../src/lib/user-delete.ts";

describe("user-delete helpers", () => {
  it("detects whether a deactivated user has any associated records", () => {
    const empty = { tasks: 0, docs: 0, workLogs: 0, weeklyReports: 0, ledDepartments: 0 };
    assert.equal(hasUserDeleteImpact(empty), false);
    assert.equal(hasUserDeleteImpact({ ...empty, tasks: 1 }), true);
    assert.equal(hasUserDeleteImpact({ ...empty, docs: 2 }), true);
    assert.equal(hasUserDeleteImpact({ ...empty, workLogs: 1 }), true);
    assert.equal(hasUserDeleteImpact({ ...empty, weeklyReports: 1 }), true);
    assert.equal(hasUserDeleteImpact({ ...empty, ledDepartments: 1 }), true);
  });

  it("matches typed confirmation username case-insensitively with optional whitespace or @ prefix", () => {
    assert.equal(matchesDeleteConfirmation("jdoe", "jdoe"), true);
    assert.equal(matchesDeleteConfirmation("  @JDoe  ", "jdoe"), true);
    assert.equal(matchesDeleteConfirmation("wrong", "jdoe"), false);
    assert.equal(matchesDeleteConfirmation("", "jdoe"), false);
    assert.equal(matchesDeleteConfirmation("jdoe", ""), false);
  });
});
