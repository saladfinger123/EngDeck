import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { computeDocsAutoOpenKeys, filterDocTreeNodes, isAdminRoute, isDocsRoute, isEditableTarget, resolveEffectiveSidebarCollapsed, type DocNavNodeLike } from "../src/lib/nav-state.ts";

test("route matchers distinguish /docs and /admin prefixes accurately", () => {
  assert.equal(isDocsRoute("/docs"), true);
  assert.equal(isDocsRoute("/docs/42"), true);
  assert.equal(isDocsRoute("/docs-archive"), false);
  assert.equal(isDocsRoute("/tasks"), false);

  assert.equal(isAdminRoute("/admin"), true);
  assert.equal(isAdminRoute("/admin/users"), true);
  assert.equal(isAdminRoute("/admin-test"), false);
  assert.equal(isAdminRoute("/projects"), false);
});

test("resolveEffectiveSidebarCollapsed auto-collapses on /docs unless manually overridden", () => {
  assert.equal(
    resolveEffectiveSidebarCollapsed({
      pathname: "/docs",
      userPrefCollapsed: false,
      docsOverrideExpanded: false,
    }),
    true,
  );
  assert.equal(
    resolveEffectiveSidebarCollapsed({
      pathname: "/docs/12",
      userPrefCollapsed: false,
      docsOverrideExpanded: true,
    }),
    false,
  );
  // Leaving /docs restores the persisted user preference.
  assert.equal(
    resolveEffectiveSidebarCollapsed({
      pathname: "/tasks",
      userPrefCollapsed: false,
      docsOverrideExpanded: false,
    }),
    false,
  );
  assert.equal(
    resolveEffectiveSidebarCollapsed({
      pathname: "/projects/EPC01",
      userPrefCollapsed: true,
      docsOverrideExpanded: true,
    }),
    true,
  );
});

test("isEditableTarget guards keyboard shortcuts inside inputs and editors", () => {
  assert.equal(isEditableTarget(null), false);
  assert.equal(isEditableTarget({ tagName: "BUTTON" }), false);
  assert.equal(isEditableTarget({ tagName: "input" }), true);
  assert.equal(isEditableTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(isEditableTarget({ tagName: "select" }), true);
  assert.equal(isEditableTarget({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(
    isEditableTarget({
      tagName: "SPAN",
      closest: (sel) => (sel.includes("contenteditable") ? {} : null),
    }),
    true,
  );
});

test("computeDocsAutoOpenKeys opens only active projects with docs plus active doc ancestors", () => {
  const open = computeDocsAutoOpenKeys({
    projects: [
      { id: 1, status: "active" },
      { id: 2, status: "active" },
      { id: 3, status: "archived" },
    ],
    rootCounts: new Map([
      ["project:1", 0],
      ["project:2", 5],
      ["project:3", 2],
    ]),
    activeNode: { id: 99, scope: "department", departmentId: 4, projectId: null },
    ancestorDocIds: [10, 20],
  });

  assert.equal(open.has("project:1"), false);
  assert.equal(open.has("project:2"), true);
  assert.equal(open.has("project:3"), false);
  assert.equal(open.has("department:4"), true);
  assert.equal(open.has("doc:10"), true);
  assert.equal(open.has("doc:20"), true);
});

test("filterDocTreeNodes matches title/docNo, retains ancestors, and guards cycles", () => {
  const sample: DocNavNodeLike[] = [
    { id: 1, parentId: null, title: "Root Spec", docNo: "DOC-01", scope: "project", projectId: 7 },
    { id: 2, parentId: 1, title: "HVAC Ducting", docNo: "HVAC-01", scope: "project", projectId: 7 },
    { id: 3, parentId: 2, title: "Fan Schedule", docNo: "HVAC-01-A", scope: "project", projectId: 7 },
    { id: 4, parentId: null, title: "Unrelated Note", docNo: "GEN-1", scope: "org" },
    // Cyclic pair to ensure depth guard terminates
    { id: 5, parentId: 6, title: "Cycle A", docNo: null, scope: "org" },
    { id: 6, parentId: 5, title: "Cycle B match", docNo: null, scope: "org" },
  ];

  const empty = filterDocTreeNodes(sample, "   ");
  assert.equal(empty.nodes.length, sample.length);

  const byDocNo = filterDocTreeNodes(sample, "hvac-01-a");
  assert.deepEqual(
    byDocNo.nodes.map((n) => n.id),
    [1, 2, 3],
  );
  assert.equal(byDocNo.matchedIds.has(3), true);
  assert.equal(byDocNo.forceOpenDocIds.has(1), true);
  assert.equal(byDocNo.forceOpenDocIds.has(2), true);
  assert.equal(byDocNo.forceOpenSpaces.has("project:7"), true);

  const cycle = filterDocTreeNodes(sample, "cycle b");
  assert.deepEqual(
    cycle.nodes.map((n) => n.id),
    [5, 6],
  );
  assert.equal(cycle.forceOpenSpaces.has("org"), true);
});
