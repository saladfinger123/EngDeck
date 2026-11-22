"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { indexTree, parseSpaceKey, spaceKey, type SpaceRef, type TreeData } from "./tree";

export type CreateDocDefaults = SpaceRef & { parentId?: number | null };

/**
 * Creates a page and navigates to it. `onCreated` lets callers (e.g. a task linking a new doc) act on the new id instead.
 */
export function CreateDocDialog({
  open,
  onOpenChange,
  defaults,
  data,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  defaults?: CreateDocDefaults;
  data?: TreeData;
  onCreated?: (id: number) => void | Promise<void>;
}) {
  const t = useTranslations("docs");
  const tc = useTranslations("common");
  const tcf = useTranslations("customFields");
  const router = useRouter();
  const apiError = useApiError();
  const titleRef = useRef<HTMLInputElement>(null);
  const [fetched, setFetched] = useState<TreeData | null>(null);
  const tree = data ?? fetched;
  const [space, setSpace] = useState(defaults ? spaceKey(defaults) : "org");
  const [parentId, setParentId] = useState<number | null>(defaults?.parentId ?? null);
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const [titleTouched, setTitleTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const showTitleError = (titleTouched || submitted) && !title.trim();

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setTitleTouched(false);
      setSubmitted(false);
    }
    onOpenChange(nextOpen);
  }

  useEffect(() => {
    if (!open || data || fetched) return;
    api<TreeData>("/docs/tree")
      .then(setFetched)
      .catch(() => undefined);
  }, [open, data, fetched]);

  const spaces = useMemo(() => {
    if (!tree) return [];
    return [
      { key: "org", label: t("orgSpace"), group: "org" as const },
      ...tree.spaces.departments.filter((d) => d.canCreate).map((d) => ({ key: `department:${d.id}`, label: d.name, group: "department" as const })),
      ...tree.spaces.projects.filter((p) => p.canCreate).map((p) => ({ key: `project:${p.id}`, label: `${p.key} · ${p.name}`, group: "project" as const })),
    ];
  }, [tree, t]);

  const parents = useMemo(() => {
    if (!tree) return [];
    const { byParent, roots } = indexTree(tree.nodes);
    const out: { id: number; title: string; depth: number }[] = [];
    const walk = (list: typeof tree.nodes, depth: number) => {
      for (const n of list) {
        out.push({ id: n.id, title: n.title, depth });
        walk(byParent.get(n.id) ?? [], depth + 1);
      }
    };
    walk(roots.get(space) ?? [], 0);
    return out;
  }, [tree, space]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!title.trim()) {
      titleRef.current?.focus();
      return;
    }
    setPending(true);
    try {
      const ref = parseSpaceKey(space);
      const doc = await api<{ id: number }>("/docs", { body: { title: title.trim(), ...ref, parentId } });
      toast.success(t("create.created"));
      handleOpenChange(false);
      if (onCreated) await onCreated(doc.id);
      else router.push(`/docs/${doc.id}?edit=1`);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  const groupLabel = { org: t("spaces.org"), department: t("spaces.department"), project: t("spaces.project") };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{defaults?.parentId ? t("newSub") : t("create.title")}</DialogTitle>
          <DialogDescription>{t("create.description")}</DialogDescription>
        </DialogHeader>
        {!tree ? (
          <div className="flex justify-center py-8">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <form id="create-doc" onSubmit={submit} noValidate className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="doc-title">{t("create.titleLabel")}</Label>
              <Input
                ref={titleRef}
                id="doc-title"
                autoFocus
                value={title}
                aria-invalid={showTitleError ? true : false}
                aria-describedby={showTitleError ? "doc-title-error" : undefined}
                onBlur={() => setTitleTouched(true)}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("create.titlePlaceholder")}
                maxLength={300}
              />
              {showTitleError && (
                <p id="doc-title-error" className="text-xs text-destructive">
                  {tcf("requiredMissing", { name: t("create.titleLabel") })}
                </p>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor="doc-space">{t("create.space")}</Label>
              <Select
                value={space}
                onValueChange={(v) => {
                  setSpace(v);
                  setParentId(null);
                }}
              >
                <SelectTrigger id="doc-space" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["org", "department", "project"] as const).map((g) => {
                    const items = spaces.filter((s) => s.group === g);
                    if (!items.length) return null;
                    return (
                      <SelectGroup key={g}>
                        <SelectLabel>{groupLabel[g]}</SelectLabel>
                        {items.map((s) => (
                          <SelectItem key={s.key} value={s.key}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="doc-parent">{t("create.parent")}</Label>
              <Select value={parentId ? String(parentId) : "none"} onValueChange={(v) => setParentId(v === "none" ? null : Number(v))}>
                <SelectTrigger id="doc-parent" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("create.noParent")}</SelectItem>
                  {parents.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      <span style={{ paddingLeft: p.depth * 12 }} className="truncate">
                        {p.title}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="create-doc" disabled={pending || !tree}>
            {pending && <Loader2 className="animate-spin" />}
            {pending ? tc("creating") : tc("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
