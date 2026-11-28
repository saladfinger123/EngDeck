import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { collectDescendantIds, flattenDepartmentTree, normalizeDepartmentPath, resolveDepartmentPathMap } from "../src/lib/department-tree.ts";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { DISCIPLINE_CODE_RE, formatDisciplineLabel, resolveDisciplineLabel, selectableDisciplines } from "../src/lib/doc-engineering.ts";

describe("department-tree helpers", () => {
  const sample = [
    { id: 1, name: "工程一部", parentId: null },
    { id: 2, name: "电气室", parentId: 1 },
    { id: 3, name: "二次组", parentId: 2 },
    { id: 4, name: "工程二部", parentId: null },
    { id: 5, name: "电气室", parentId: 4 },
    { id: 6, name: "孤儿部门", parentId: 999 },
  ];

  it("flattens tree with depth, path, and orphan fallback", () => {
    const flat = flattenDepartmentTree(sample);
    assert.deepEqual(
      flat.map((d) => [d.id, d.depth, d.path]),
      [
        [1, 0, "工程一部"],
        [2, 1, "工程一部 / 电气室"],
        [3, 2, "工程一部 / 电气室 / 二次组"],
        [4, 0, "工程二部"],
        [5, 1, "工程二部 / 电气室"],
        [6, 0, "孤儿部门"],
      ],
    );
  });

  it("collects self and all descendants safely even on cycles", () => {
    const descendants = collectDescendantIds(sample, 1);
    assert.deepEqual([...descendants].sort((a, b) => a - b), [1, 2, 3]);

    const cyclic = [
      { id: 10, parentId: 11 },
      { id: 11, parentId: 10 },
    ];
    assert.deepEqual([...collectDescendantIds(cyclic, 10)].sort((a, b) => a - b), [10, 11]);
  });

  it("resolves unique names, full paths, and marks ambiguous duplicate names", () => {
    const { byPath, byName } = resolveDepartmentPathMap(sample);
    assert.equal(byPath.get(normalizeDepartmentPath("工程一部 / 电气室")), 2);
    assert.equal(byPath.get(normalizeDepartmentPath("工程二部 > 电气室")), 5);
    assert.equal(byName.get("工程一部"), 1);
    assert.equal(byName.get("电气室"), "ambiguous");
    assert.equal(byName.get("不存在"), undefined);
  });
});

describe("discipline helpers", () => {
  const items = [
    { code: "electrical", name: "电气", nameEn: "Electrical", isActive: true },
    { code: "firefighting", name: "消防", nameEn: "Firefighting", isActive: false },
    { code: "custom_only_zh", name: "储运", nameEn: null, isActive: true },
  ];

  it("validates discipline code regex", () => {
    assert.equal(DISCIPLINE_CODE_RE.test("electrical"), true);
    assert.equal(DISCIPLINE_CODE_RE.test("civil_steel_2"), true);
    assert.equal(DISCIPLINE_CODE_RE.test("1bad"), false);
    assert.equal(DISCIPLINE_CODE_RE.test("BadCode"), false);
    assert.equal(DISCIPLINE_CODE_RE.test("bad-code"), false);
  });

  it("formats localized labels and falls back safely for unknown codes", () => {
    assert.equal(formatDisciplineLabel(items[0], "zh-CN"), "电气");
    assert.equal(formatDisciplineLabel(items[0], "en"), "Electrical");
    assert.equal(formatDisciplineLabel(items[2], "en"), "储运");
    assert.equal(resolveDisciplineLabel("firefighting", items, "en"), "Firefighting");
    assert.equal(resolveDisciplineLabel("legacy_removed", items, "zh-CN"), "legacy_removed");
    assert.equal(resolveDisciplineLabel(null, items, "zh-CN"), "");
  });

  it("filters selectable disciplines while preserving current inactive selection", () => {
    assert.deepEqual(
      selectableDisciplines(items, null).map((d) => d.code),
      ["electrical", "custom_only_zh"],
    );
    assert.deepEqual(
      selectableDisciplines(items, "firefighting").map((d) => d.code),
      ["electrical", "firefighting", "custom_only_zh"],
    );
  });
});
