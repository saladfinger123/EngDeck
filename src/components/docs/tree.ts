import type { DocSpaces, DocTreeNode } from "@/server/services/docs";

export type TreeData = { nodes: DocTreeNode[]; spaces: DocSpaces };
export type SpaceRef = { scope: "org" | "department" | "project"; departmentId?: number | null; projectId?: number | null };

export const spaceKey = (s: SpaceRef) =>
  s.scope === "org" ? "org" : s.scope === "department" ? `department:${s.departmentId}` : `project:${s.projectId}`;

export function parseSpaceKey(key: string): SpaceRef {
  const [scope, id] = key.split(":");
  if (scope === "department") return { scope, departmentId: Number(id) };
  if (scope === "project") return { scope, projectId: Number(id) };
  return { scope: "org" };
}

/** Children by parent id; top-level pages are grouped under their space key. */
export function indexTree(nodes: DocTreeNode[]) {
  const byParent = new Map<number, DocTreeNode[]>();
  const roots = new Map<string, DocTreeNode[]>();
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    if (n.parentId && ids.has(n.parentId)) {
      const list = byParent.get(n.parentId) ?? [];
      list.push(n);
      byParent.set(n.parentId, list);
    } else {
      const k = spaceKey(n);
      const list = roots.get(k) ?? [];
      list.push(n);
      roots.set(k, list);
    }
  }
  return { byParent, roots, byId: new Map(nodes.map((n) => [n.id, n])) };
}

export function ancestorIds(nodes: Map<number, DocTreeNode>, id: number) {
  const out: number[] = [];
  let cur = nodes.get(id);
  for (let i = 0; cur?.parentId && i < 30; i++) {
    out.push(cur.parentId);
    cur = nodes.get(cur.parentId);
  }
  return out;
}

export function descendantIds(byParent: Map<number, Array<{ id: number }>>, rootId: number): Set<number> {
  const out = new Set<number>();
  const stack = [...(byParent.get(rootId) ?? [])];
  while (stack.length) {
    const node = stack.pop()!;
    if (out.has(node.id)) continue;
    out.add(node.id);
    const kids = byParent.get(node.id);
    if (kids?.length) stack.push(...kids);
  }
  return out;
}

export function countSpaceDocs(nodes: SpaceRef[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const n of nodes) {
    const k = spaceKey(n);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
}

export function filterVisibleDocProjects<T extends { id: number; status: string }>(
  projects: T[],
  nodes: Array<{ scope: string; projectId?: number | null }>,
): T[] {
  const projectIdsWithDocs = new Set<number>();
  for (const n of nodes) {
    if (n.scope === "project" && n.projectId) projectIdsWithDocs.add(n.projectId);
  }
  return projects.filter((p) => p.status === "active" || projectIdsWithDocs.has(p.id));
}
