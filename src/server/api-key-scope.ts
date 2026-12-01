export const API_KEY_ACCESS_MODES = ["read_only", "standard", "full"] as const;
export type ApiKeyAccessMode = (typeof API_KEY_ACCESS_MODES)[number];

export type ApiKeyScope = {
  mode: ApiKeyAccessMode;
  allowedProjectIds: number[] | null;
};

export function normalizeAccessMode(value: unknown): ApiKeyAccessMode {
  return value === "read_only" || value === "standard" || value === "full" ? value : "read_only";
}

/**
 * Intersects a user's visible project ids (`null` = unrestricted) with an API key's optional project whitelist.
 * Returns `null` when both are unrestricted.
 */
export function intersectAllowedProjects(userProjectIds: number[] | null, scope?: ApiKeyScope): number[] | null {
  if (!scope?.allowedProjectIds) return userProjectIds;
  const allowed = new Set(scope.allowedProjectIds);
  if (userProjectIds === null) return Array.from(allowed);
  return userProjectIds.filter((id) => allowed.has(id));
}

export function isProjectScopedKey(scope?: ApiKeyScope): boolean {
  return Boolean(scope?.allowedProjectIds?.length);
}

export function isProjectAllowedByScope(projectId: number, scope?: ApiKeyScope): boolean {
  if (!scope?.allowedProjectIds) return true;
  return scope.allowedProjectIds.includes(projectId);
}

export function isMcpToolAllowed(
  tool: { readOnly?: boolean; destructive?: boolean; adminOnly?: boolean },
  isUserAdmin: boolean,
  scope?: ApiKeyScope,
): boolean {
  const effectiveAdmin = isUserAdmin && (!scope || (scope.mode === "full" && !isProjectScopedKey(scope)));
  if (tool.adminOnly && !effectiveAdmin) return false;
  if (!scope || scope.mode === "full") return true;
  if (scope.mode === "read_only") return tool.readOnly === true;
  return !tool.destructive;
}

const STANDARD_BLOCKED_REST_PREFIX = /^\/api\/v1\/(users|departments|disciplines|config|webhooks)(\/|$)/;
const ADMIN_ALL_METHODS_REST_PREFIX = /^\/api\/v1\/(webhooks(\/|$)|config\/custom-fields(\/|$))/;
const PROJECT_SCOPED_BLOCKED_REST_PREFIX = /^\/api\/v1\/messages(\/|$)/;

/**
 * Checks whether a REST request is permitted by the given API key scope.
 * Returns a human-readable error reason if denied, or `null` if allowed.
 */
export function checkRestApiKeyAccess(method: string, pathname: string, scope?: ApiKeyScope): string | null {
  if (!scope) return null;
  const upperMethod = method.toUpperCase();
  const isRead = upperMethod === "GET" || upperMethod === "HEAD";
  if (isProjectScopedKey(scope)) {
    if (PROJECT_SCOPED_BLOCKED_REST_PREFIX.test(pathname)) {
      return "Project-scoped API keys cannot access direct messages";
    }
    if (upperMethod === "POST" && /^\/api\/v1\/projects\/?$/.test(pathname)) {
      return "Project-scoped API keys cannot create projects";
    }
    if (ADMIN_ALL_METHODS_REST_PREFIX.test(pathname)) {
      return "Project-scoped API keys cannot access administrative endpoints";
    }
    if (!isRead && STANDARD_BLOCKED_REST_PREFIX.test(pathname)) {
      return "Project-scoped API keys cannot access administrative endpoints";
    }
  }
  if (scope.mode === "full") return null;
  if (ADMIN_ALL_METHODS_REST_PREFIX.test(pathname)) {
    return "API key scope does not permit administrative webhooks or custom-fields endpoints";
  }
  if (scope.mode === "read_only") {
    if (!isRead) {
      return "Read-only API keys only allow GET and HEAD requests";
    }
    return null;
  }
  if (upperMethod === "DELETE") {
    return "Standard API keys cannot perform DELETE requests";
  }
  if (/^\/api\/v1\/projects\/[^/]+\/(archive|restore)\/?$/.test(pathname)) {
    return "Standard API keys cannot archive or restore projects";
  }
  if (!isRead && STANDARD_BLOCKED_REST_PREFIX.test(pathname)) {
    return "Standard API keys cannot access administrative endpoints";
  }
  return null;
}
