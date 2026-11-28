export type NavScope = "org" | "department" | "project";

export interface DocNavNodeLike {
  id: number;
  parentId?: number | null;
  title: string;
  docNo?: string | null;
  scope: NavScope;
  departmentId?: number | null;
  projectId?: number | null;
}

export interface ProjectNavLike {
  id: number;
  status: string;
}

export interface EditableTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

export function isDocsRoute(pathname: string): boolean {
  return pathname === "/docs" || pathname.startsWith("/docs/");
}

export function isAdminRoute(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

export function resolveEffectiveSidebarCollapsed(opts: {
  pathname: string;
  userPrefCollapsed: boolean;
  docsOverrideExpanded: boolean;
}): boolean {
  if (isDocsRoute(opts.pathname)) {
    return !opts.docsOverrideExpanded;
  }
  return opts.userPrefCollapsed;
}

export function isEditableTarget(target: EditableTargetLike | null | undefined): boolean {
  if (!target) return false;
  const tag = target.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  if (typeof target.closest === "function") {
    return Boolean(target.closest('[contenteditable="true"], [role="textbox"]'));
  }
  return false;
}

function getSpaceKey(node: {
  scope: NavScope;
  departmentId?: number | null;
  projectId?: number | null;
}): string {
  if (node.scope === "org") return "org";
  if (node.scope === "department") return `department:${node.departmentId}`;
  return `project:${node.projectId}`;
}

/**
 * Only auto-open active projects that actually contain at least one root doc,
 * plus the active document's ancestor chain and containing space.
 */
export function computeDocsAutoOpenKeys(params: {
  projects: ProjectNavLike[];
  rootCounts: Map<string, number>;
  activeNode?: Pick<DocNavNodeLike, "id" | "scope" | "departmentId" | "projectId">;
  ancestorDocIds?: number[];
}): Set<string> {
  const open = new Set<string>();
  for (const p of params.projects) {
    const key = `project:${p.id}`;
    if (p.status === "active" && (params.rootCounts.get(key) ?? 0) > 0) {
      open.add(key);
    }
  }
  if (params.activeNode) {
    for (const id of params.ancestorDocIds ?? []) {
      open.add(`doc:${id}`);
    }
    open.add(getSpaceKey(params.activeNode));
  }
  return open;
}

export function filterDocTreeNodes<T extends DocNavNodeLike>(
  nodes: T[],
  query: string,
): {
  nodes: T[];
  matchedIds: Set<number>;
  forceOpenDocIds: Set<number>;
  forceOpenSpaces: Set<string>;
} {
  const q = query.trim().toLowerCase();
  if (!q) {
    return {
      nodes,
      matchedIds: new Set<number>(),
      forceOpenDocIds: new Set<number>(),
      forceOpenSpaces: new Set<string>(),
    };
  }

  const byId = new Map<number, T>();
  for (const n of nodes) byId.set(n.id, n);

  const matchedIds = new Set<number>();
  const keptIds = new Set<number>();
  const forceOpenDocIds = new Set<number>();
  const forceOpenSpaces = new Set<string>();

  for (const n of nodes) {
    const titleHit = n.title.toLowerCase().includes(q);
    const docNoHit = (n.docNo ?? "").toLowerCase().includes(q);
    if (!titleHit && !docNoHit) continue;

    matchedIds.add(n.id);
    keptIds.add(n.id);
    forceOpenSpaces.add(getSpaceKey(n));

    let cur: T | undefined = n;
    for (let depth = 0; cur?.parentId && depth < 30; depth++) {
      const parent = byId.get(cur.parentId);
      if (!parent) break;
      keptIds.add(parent.id);
      forceOpenDocIds.add(parent.id);
      if (keptIds.size > nodes.length) break;
      cur = parent;
    }
  }

  return {
    nodes: nodes.filter((n) => keptIds.has(n.id)),
    matchedIds,
    forceOpenDocIds,
    forceOpenSpaces,
  };
}
