import { isProjectScopedKey, type ApiKeyScope } from "../api-key-scope";

/** Project-scoped keys may read org/department docs, but may not write them. */
export function projectScopedBlocksNonProject(scope: ApiKeyScope | undefined, docScope: string): boolean {
  return isProjectScopedKey(scope) && docScope !== "project";
}

/** Org wiki pages stay editable by members; delete and move stay with the author or an admin. */
export function orgDeleteOrMoveAllowed(isAdminUser: boolean, authorId: number | null, userId: number): boolean {
  return isAdminUser || (authorId != null && authorId === userId);
}
