import type { RichValue } from "@/components/rich-text/editor";

const PREFIX = "vertex:doc-draft:v1:";

export type DocDraft = {
  title: string;
  value: RichValue | null;
  baseUpdatedAt: string;
};

export const docDraftKey = (userId: number, docId: number) => `${PREFIX}${userId}:${docId}`;

export function readDocDraft(storage: Storage, key: string): DocDraft | null {
  const raw = storage.getItem(key);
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
    storage.removeItem(key);
    return null;
  }
}

export function clearUserDocDrafts(storage: Storage, userId: number) {
  const prefix = `${PREFIX}${userId}:`;
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) storage.removeItem(key);
  }
}
