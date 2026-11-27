import type { RichValue } from "@/components/rich-text/viewer";

const PREFIX = "engdeck:doc-draft:v1:";

export type DocDraft = {
  title: string;
  value: RichValue | null;
  baseUpdatedAt: string;
};

export const docDraftKey = (userId: number, docId: number) => `${PREFIX}${userId}:${docId}`;

export function readDocDraft(storage: Storage, key: string): DocDraft | null {
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const draft: unknown = JSON.parse(raw);
    if (!draft || typeof draft !== "object") throw new Error("Invalid draft");
    const value = draft as Partial<DocDraft>;
    if (typeof value.title !== "string" || typeof value.baseUpdatedAt !== "string") throw new Error("Invalid draft");
    if (value.value !== null) {
      const rich = value.value;
      if (!rich || typeof rich !== "object" || typeof rich.html !== "string" || typeof rich.text !== "string" ||
        typeof rich.empty !== "boolean" || !rich.json || typeof rich.json !== "object") throw new Error("Invalid draft");
    }
    return value as DocDraft;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage access errors in private/restricted contexts.
    }
    return null;
  }
}

export function clearUserDocDrafts(storage: Storage, userId: number) {
  try {
    const prefix = `${PREFIX}${userId}:`;
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key?.startsWith(prefix)) storage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in private/restricted contexts.
  }
}
