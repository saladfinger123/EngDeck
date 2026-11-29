/** True when a doc update should store a revision of the row captured under the row lock. */
export function shouldSnapshotDoc(
  patch: { title?: string; content?: unknown; revision?: string | null },
  current: { title: string; content: unknown; revision: string | null },
): boolean {
  return (
    (patch.title !== undefined && patch.title !== current.title) ||
    (patch.content !== undefined && JSON.stringify(patch.content) !== JSON.stringify(current.content)) ||
    (patch.revision !== undefined && patch.revision !== current.revision)
  );
}
