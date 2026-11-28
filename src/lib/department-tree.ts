export type TreeDepartment = {
  id: number;
  name: string;
  parentId: number | null;
};

export type FlatDepartmentNode<T extends TreeDepartment> = T & {
  depth: number;
  path: string;
};

/** Flattens departments into pre-order tree traversal with depth and full path (e.g. "Engineering / Electrical"). */
export function flattenDepartmentTree<T extends TreeDepartment>(list: T[]): FlatDepartmentNode<T>[] {
  const byId = new Map(list.map((d) => [d.id, d]));
  const children = new Map<number | null, T[]>();
  for (const d of list) {
    const parent = d.parentId != null && d.parentId !== d.id && byId.has(d.parentId) ? d.parentId : null;
    const arr = children.get(parent) ?? [];
    arr.push(d);
    children.set(parent, arr);
  }
  const out: FlatDepartmentNode<T>[] = [];
  const visited = new Set<number>();
  const walk = (parent: number | null, depth: number, prefix: string[]) => {
    for (const d of children.get(parent) ?? []) {
      if (visited.has(d.id)) continue;
      visited.add(d.id);
      const segments = [...prefix, d.name.trim()];
      out.push({ ...d, depth, path: segments.join(" / ") });
      walk(d.id, depth + 1, segments);
    }
  };
  walk(null, 0, []);
  // Guard against cycles among orphaned subsets.
  for (const d of list) {
    if (!visited.has(d.id)) {
      visited.add(d.id);
      out.push({ ...d, depth: 0, path: d.name.trim() });
    }
  }
  return out;
}

/** Returns `rootId` plus all descendant department IDs (cycle-safe). */
export function collectDescendantIds(list: { id: number; parentId: number | null }[], rootId: number): Set<number> {
  const children = new Map<number, number[]>();
  for (const d of list) {
    if (d.parentId == null) continue;
    const arr = children.get(d.parentId) ?? [];
    arr.push(d.id);
    children.set(d.parentId, arr);
  }
  const result = new Set<number>([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const childId of children.get(cur) ?? []) {
      if (!result.has(childId)) {
        result.add(childId);
        queue.push(childId);
      }
    }
  }
  return result;
}

export function normalizeDepartmentPath(raw: string): string {
  return raw
    .split(/[/>]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .join("/");
}

/** Builds path and leaf-name lookups for Excel user import; duplicate leaf names resolve to "ambiguous". */
export function resolveDepartmentPathMap<T extends TreeDepartment>(list: T[]) {
  const flat = flattenDepartmentTree(list);
  const byPath = new Map<string, number>();
  const byName = new Map<string, number | "ambiguous">();
  for (const node of flat) {
    byPath.set(normalizeDepartmentPath(node.path), node.id);
    const leaf = node.name.trim().toLowerCase();
    const existing = byName.get(leaf);
    if (existing === undefined) byName.set(leaf, node.id);
    else if (existing !== node.id) byName.set(leaf, "ambiguous");
  }
  return { flat, byPath, byName };
}
