import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { intersectAllowedProjects, isProjectAllowedByScope, isMcpToolAllowed, checkRestApiKeyAccess, type ApiKeyScope } from "../src/server/api-key-scope.ts";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { escapeExcelCell, bulkUpdateTasksInput, validateImportDate } from "../src/server/task-excel-utils.ts";

describe("intersectAllowedProjects & isProjectAllowedByScope", () => {
  it("handles unrestricted users and scopes", () => {
    assert.equal(intersectAllowedProjects(null), null);
    assert.equal(intersectAllowedProjects(null, { mode: "standard", allowedProjectIds: null }), null);
    assert.deepEqual(intersectAllowedProjects([1, 2, 3], { mode: "full", allowedProjectIds: null }), [1, 2, 3]);
    assert.equal(isProjectAllowedByScope(42), true);
    assert.equal(isProjectAllowedByScope(42, { mode: "read_only", allowedProjectIds: null }), true);
  });

  it("intersects project whitelists for both admin (null) and scoped users", () => {
    const scope: ApiKeyScope = { mode: "standard", allowedProjectIds: [2, 5, 8] };
    assert.deepEqual(intersectAllowedProjects(null, scope), [2, 5, 8]);
    assert.deepEqual(intersectAllowedProjects([1, 2, 3, 5], scope), [2, 5]);
    assert.deepEqual(intersectAllowedProjects([1, 2], { mode: "read_only", allowedProjectIds: [] }), []);
    assert.equal(isProjectAllowedByScope(2, scope), true);
    assert.equal(isProjectAllowedByScope(3, scope), false);
  });
});

describe("isMcpToolAllowed", () => {
  const readTool = { readOnly: true };
  const writeTool = { readOnly: false, destructive: false };
  const destructiveTool = { destructive: true };
  const adminTool = { adminOnly: true };
  const adminReadTool = { readOnly: true, adminOnly: true };

  it("enforces read_only mode regardless of admin role", () => {
    const scope: ApiKeyScope = { mode: "read_only", allowedProjectIds: null };
    for (const isAdmin of [false, true]) {
      assert.equal(isMcpToolAllowed(readTool, isAdmin, scope), true);
      assert.equal(isMcpToolAllowed(writeTool, isAdmin, scope), false);
      assert.equal(isMcpToolAllowed(destructiveTool, isAdmin, scope), false);
      assert.equal(isMcpToolAllowed(adminTool, isAdmin, scope), false);
      assert.equal(isMcpToolAllowed(adminReadTool, isAdmin, scope), false);
    }
  });

  it("enforces standard mode (allows non-destructive writes, blocks destructive and admin)", () => {
    const scope: ApiKeyScope = { mode: "standard", allowedProjectIds: null };
    for (const isAdmin of [false, true]) {
      assert.equal(isMcpToolAllowed(readTool, isAdmin, scope), true);
      assert.equal(isMcpToolAllowed(writeTool, isAdmin, scope), true);
      assert.equal(isMcpToolAllowed(destructiveTool, isAdmin, scope), false);
      assert.equal(isMcpToolAllowed(adminTool, isAdmin, scope), false);
      assert.equal(isMcpToolAllowed(adminReadTool, isAdmin, scope), false);
    }
  });

  it("enforces full mode respecting user admin status", () => {
    const scope: ApiKeyScope = { mode: "full", allowedProjectIds: null };
    assert.equal(isMcpToolAllowed(readTool, false, scope), true);
    assert.equal(isMcpToolAllowed(writeTool, false, scope), true);
    assert.equal(isMcpToolAllowed(destructiveTool, false, scope), true);
    assert.equal(isMcpToolAllowed(adminTool, false, scope), false);
    assert.equal(isMcpToolAllowed(adminReadTool, false, scope), false);

    assert.equal(isMcpToolAllowed(readTool, true, scope), true);
    assert.equal(isMcpToolAllowed(writeTool, true, scope), true);
    assert.equal(isMcpToolAllowed(destructiveTool, true, scope), true);
    assert.equal(isMcpToolAllowed(adminTool, true, scope), true);
    assert.equal(isMcpToolAllowed(adminReadTool, true, scope), true);
  });
});

describe("checkRestApiKeyAccess", () => {
  it("allows everything under full or undefined scope", () => {
    assert.equal(checkRestApiKeyAccess("GET", "/api/v1/tasks"), null);
    assert.equal(checkRestApiKeyAccess("DELETE", "/api/v1/users/1", { mode: "full", allowedProjectIds: null }), null);
  });

  it("restricts read_only to GET and HEAD", () => {
    const scope: ApiKeyScope = { mode: "read_only", allowedProjectIds: null };
    assert.equal(checkRestApiKeyAccess("GET", "/api/v1/tasks", scope), null);
    assert.equal(checkRestApiKeyAccess("head", "/api/v1/tasks", scope), null);
    assert.notEqual(checkRestApiKeyAccess("POST", "/api/v1/tasks", scope), null);
    assert.notEqual(checkRestApiKeyAccess("PATCH", "/api/v1/tasks/PJ-1", scope), null);
    assert.notEqual(checkRestApiKeyAccess("DELETE", "/api/v1/tasks/PJ-1", scope), null);
  });

  it("restricts standard from DELETE and admin paths", () => {
    const scope: ApiKeyScope = { mode: "standard", allowedProjectIds: null };
    const readOnly: ApiKeyScope = { mode: "read_only", allowedProjectIds: null };
    assert.equal(checkRestApiKeyAccess("GET", "/api/v1/tasks", scope), null);
    assert.equal(checkRestApiKeyAccess("POST", "/api/v1/tasks", scope), null);
    assert.equal(checkRestApiKeyAccess("PATCH", "/api/v1/tasks/PJ-1", scope), null);
    assert.notEqual(checkRestApiKeyAccess("DELETE", "/api/v1/tasks/PJ-1", scope), null);
    assert.notEqual(checkRestApiKeyAccess("POST", "/api/v1/projects/PJ/archive", scope), null);
    assert.notEqual(checkRestApiKeyAccess("POST", "/api/v1/projects/PJ/restore", scope), null);
    for (const path of ["/api/v1/users", "/api/v1/users/2", "/api/v1/departments", "/api/v1/disciplines", "/api/v1/config"]) {
      assert.equal(checkRestApiKeyAccess("GET", path, scope), null);
      assert.notEqual(checkRestApiKeyAccess("POST", path, scope), null);
    }
    for (const path of ["/api/v1/webhooks/1", "/api/v1/config/custom-fields"]) {
      assert.notEqual(checkRestApiKeyAccess("GET", path, readOnly), null);
      assert.notEqual(checkRestApiKeyAccess("GET", path, scope), null);
      assert.notEqual(checkRestApiKeyAccess("POST", path, scope), null);
    }
  });
});

describe("escapeExcelCell", () => {
  it("prefixes formula-injection characters with a single quote", () => {
    assert.equal(escapeExcelCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
    assert.equal(escapeExcelCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
    assert.equal(escapeExcelCell("-1+1"), "'-1+1");
    assert.equal(escapeExcelCell("@SUM(1,2)"), "'@SUM(1,2)");
    assert.equal(escapeExcelCell("\t123"), "'\t123");
    assert.equal(escapeExcelCell("\r123"), "'\r123");
  });

  it("leaves normal strings, numbers, and nullish values safe", () => {
    assert.equal(escapeExcelCell(null), "");
    assert.equal(escapeExcelCell(undefined), "");
    assert.equal(escapeExcelCell(""), "");
    assert.equal(escapeExcelCell(42), "42");
    assert.equal(escapeExcelCell("Normal task title"), "Normal task title");
    assert.equal(escapeExcelCell("a=b+c-d@e"), "a=b+c-d@e");
  });
});

describe("bulkUpdateTasksInput & validateImportDate", () => {
  it("rejects 0 items, >100 items, and payloads with no update fields", () => {
    assert.equal(bulkUpdateTasksInput.safeParse({ taskIds: [], statusId: 1 }).success, false);
    const overLimit = Array.from({ length: 101 }, (_, i) => i + 1);
    assert.equal(bulkUpdateTasksInput.safeParse({ taskIds: overLimit, statusId: 1 }).success, false);
    assert.equal(bulkUpdateTasksInput.safeParse({ taskIds: [1, 2] }).success, false);
  });

  it("accepts valid bounds (1..100 items) and validates dates", () => {
    const maxItems = Array.from({ length: 100 }, (_, i) => i + 1);
    assert.equal(bulkUpdateTasksInput.safeParse({ taskIds: maxItems, statusId: 3 }).success, true);
    assert.equal(
      bulkUpdateTasksInput.safeParse({ taskIds: [5], nextFollowUpDate: "2026-11-30", waitingOn: null }).success,
      true,
    );
    assert.equal(
      bulkUpdateTasksInput.safeParse({ taskIds: [5], nextFollowUpDate: "2026-02-30" }).success,
      false,
    );
    assert.equal(validateImportDate("2026-11-27"), true);
    assert.equal(validateImportDate("2026-02-29"), false);
  });
});
