"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LazyRichTextEditor } from "@/components/rich-text/lazy-editor";
import { RichTextView, isRichEmpty, type RichValue } from "@/components/rich-text/viewer";

/** Task description stored as HTML (older plain-text descriptions still render). */
export function DescriptionEditor({
  description,
  editable,
  taskKey,
  onSave,
}: {
  description: string | null;
  editable: boolean;
  taskKey: string;
  onSave: (v: string | null) => Promise<void>;
}) {
  const t = useTranslations("tasks");
  const tc = useTranslations("common");
  const te = useTranslations("editor");
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<RichValue | null>(null);
  const [pending, setPending] = useState(false);
  const empty = isRichEmpty(description);

  async function save(v: RichValue | null = value) {
    if (!v) return setEditing(false);
    setPending(true);
    await onSave(v.empty ? null : v.html);
    setPending(false);
    setEditing(false);
  }

  async function uploadImage(file: File) {
    const form = new FormData();
    form.set("file", file);
    const res = await fetch(`/api/v1/tasks/${taskKey}/attachments`, { method: "POST", body: form, credentials: "same-origin" });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      toast.error(te("imageUploadFailed"));
      throw new Error(json?.error?.message ?? "upload failed");
    }
    // list is newest-first; the file we just uploaded is at the front
    const list = json.data as { id: number; filename: string; url: string }[];
    const uploaded = list[0];
    if (!uploaded) throw new Error("upload failed");
    return { url: uploaded.url, alt: file.name };
  }

  if (editing) {
    return (
      <div className="space-y-2">
        <LazyRichTextEditor
          content={description}
          autoFocus
          placeholder={t("fields.descriptionPlaceholder")}
          onChange={setValue}
          onSubmit={(v) => save(v)}
          onUploadImage={uploadImage}
        />
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto text-xs text-muted-foreground">{te("saveHint")}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setValue(null);
              setEditing(false);
            }}
          >
            {tc("cancel")}
          </Button>
          <Button size="sm" disabled={pending} onClick={() => save()}>
            {pending && <Loader2 className="animate-spin" />}
            {tc("save")}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <section className="group relative">
      {!empty ? (
        <div className="rounded-lg px-2 py-1 pr-10">
          <RichTextView content={description} />
        </div>
      ) : editable ? (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="w-full rounded-lg border border-dashed px-3 py-4 text-left text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
        >
          {t("detail.addDescription")}
        </button>
      ) : (
        <p className="px-2 text-sm text-muted-foreground">{t("detail.noDescription")}</p>
      )}
      {editable && !empty && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="absolute top-0 right-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          onClick={() => setEditing(true)}
          aria-label={tc("edit")}
        >
          <Pencil />
        </Button>
      )}
    </section>
  );
}
