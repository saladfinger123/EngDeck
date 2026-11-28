"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useAppData } from "@/components/app-data";
import { BookMarked, Check, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  DOC_AI_POLICIES,
  DOC_STATUSES,
  DOC_TYPES,
  formatDisciplineLabel,
  recommendedFolderTitleForDocType,
  selectableDisciplines,
  type DocAiPolicy,
  type DocDiscipline,
  type DocStatus,
  type DocType,
} from "@/lib/doc-engineering";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { indexTree, type TreeData } from "./tree";

const NONE = "__none__";

export function DistillTaskDocDialog({
  open,
  onOpenChange,
  taskKey,
  taskTitle,
  projectId,
  initialMarkdown,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  taskKey: string;
  taskTitle: string;
  projectId: number;
  initialMarkdown?: string;
}) {
  const t = useTranslations("docs");
  const locale = useLocale();
  const { meta } = useAppData();
  const td = useTranslations("docs.distill");
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();
  const [tree, setTree] = useState<TreeData | null>(null);
  const [mode, setMode] = useState<"create" | "append">("create");
  const [title, setTitle] = useState(`[${taskKey}] ${taskTitle}`);
  const [parentId, setParentId] = useState<number | null>(null);
  const [targetDocId, setTargetDocId] = useState<number | null>(null);
  const [appendQuery, setAppendQuery] = useState("");
  const [heading, setHeading] = useState(`${taskKey} ${taskTitle}`);
  const [docNo, setDocNo] = useState(taskKey);
  const [docType, setDocType] = useState<DocType>("archive");
  const [discipline, setDiscipline] = useState<DocDiscipline | null>(null);
  const [docStatus, setDocStatus] = useState<DocStatus>("effective");
  const [aiPolicy, setAiPolicy] = useState<DocAiPolicy>("append_only");
  const [pinnedForAi, setPinnedForAi] = useState(false);
  const [markdown, setMarkdown] = useState(initialMarkdown ?? "");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    api<TreeData>(`/docs/tree?projectId=${projectId}`)
      .then((res) => {
        setTree(res);
        const recTitle = recommendedFolderTitleForDocType(docType);
        const folder = res.nodes.find((n) => !n.parentId && n.title.trim() === recTitle);
        if (folder) setParentId(folder.id);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectId]);

  const projectDocs = useMemo(() => {
    if (!tree) return [];
    const { byParent, roots } = indexTree(tree.nodes);
    const out: { id: number; title: string; depth: number; aiPolicy: DocAiPolicy; docNo: string | null; docStatus: DocStatus | null }[] = [];
    const walk = (list: typeof tree.nodes, depth: number) => {
      for (const n of list) {
        out.push({ id: n.id, title: n.title, depth, aiPolicy: n.aiPolicy, docNo: n.docNo, docStatus: n.docStatus });
        walk(byParent.get(n.id) ?? [], depth + 1);
      }
    };
    walk(roots.get(`project:${projectId}`) ?? [], 0);
    return out;
  }, [tree, projectId]);

  const appendableDocs = useMemo(() => {
    const writable = projectDocs.filter((d) => d.aiPolicy !== "read_only" && d.docStatus !== "superseded");
    const q = appendQuery.trim().toLowerCase();
    if (!q) return writable;
    return writable.filter((d) => d.title.toLowerCase().includes(q) || (d.docNo ?? "").toLowerCase().includes(q));
  }, [projectDocs, appendQuery]);

  function onDocTypeChange(next: DocType) {
    setDocType(next);
    if (tree) {
      const recTitle = recommendedFolderTitleForDocType(next);
      const folder = tree.nodes.find((n) => !n.parentId && n.title.trim() === recTitle);
      if (folder) setParentId(folder.id);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "append" && !targetDocId) return;
    if (mode === "create" && !title.trim()) return;
    setPending(true);
    try {
      const body =
        mode === "create"
          ? {
              mode: "create" as const,
              title: title.trim(),
              parentId,
              docNo: docNo.trim() || null,
              docType,
              discipline,
              docStatus,
              aiPolicy,
              pinnedForAi,
              ...(markdown.trim() ? { markdown: markdown.trim() } : {}),
            }
          : {
              mode: "append" as const,
              docId: targetDocId!,
              heading: heading.trim() || undefined,
              ...(markdown.trim() ? { markdown: markdown.trim() } : {}),
            };
      const res = await api<{ docId: number; title: string; url: string }>(`/tasks/${encodeURIComponent(taskKey)}/distill-doc`, { body });
      toast.success(td("success", { title: res.title }), {
        action: {
          label: td("openDoc"),
          onClick: () => router.push(res.url),
        },
      });
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookMarked className="size-4 text-primary" />
            {td("title")}
          </DialogTitle>
          <DialogDescription>{td("description", { key: taskKey })}</DialogDescription>
        </DialogHeader>
        <form id="distill-task-doc" onSubmit={submit} className="grid gap-4">
          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-muted p-1">
            {(["create", "append"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  mode === m ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {td(`modes.${m}`)}
              </button>
            ))}
          </div>

          {mode === "create" ? (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="distill-title">{t("create.titleLabel")}</Label>
                <Input id="distill-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} required />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label className="text-xs">{t("create.parent")}</Label>
                  <Select value={parentId ? String(parentId) : NONE} onValueChange={(v) => setParentId(v === NONE ? null : Number(v))}>
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t("create.noParent")}</SelectItem>
                      {projectDocs.map((p) => (
                        <SelectItem key={p.id} value={String(p.id)}>
                          <span style={{ paddingLeft: p.depth * 10 }} className="truncate">
                            {p.title}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="distill-docno" className="text-xs">{t("engineering.fields.docNo")}</Label>
                  <Input id="distill-docno" value={docNo} onChange={(e) => setDocNo(e.target.value)} className="h-8 font-mono text-xs" maxLength={80} />
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs">{t("engineering.fields.docType")}</Label>
                  <Select value={docType} onValueChange={(v) => onDocTypeChange(v as DocType)}>
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DOC_TYPES.map((dt) => (
                        <SelectItem key={dt} value={dt}>{t(`engineering.docType.${dt}`)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs">{t("engineering.fields.discipline")}</Label>
                  <Select value={discipline ?? NONE} onValueChange={(v) => setDiscipline(v === NONE ? null : (v as DocDiscipline))}>
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{tc("none")}</SelectItem>
                      {selectableDisciplines(meta.disciplines, discipline).map((ds) => (
                        <SelectItem key={ds.code} value={ds.code}>{formatDisciplineLabel(ds, locale)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs">{t("engineering.fields.docStatus")}</Label>
                  <Select value={docStatus} onValueChange={(v) => setDocStatus(v as DocStatus)}>
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DOC_STATUSES.map((st) => (
                        <SelectItem key={st} value={st}>{t(`engineering.docStatus.${st}`)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs">{t("engineering.fields.aiPolicy")}</Label>
                  <Select value={aiPolicy} onValueChange={(v) => setAiPolicy(v as DocAiPolicy)}>
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DOC_AI_POLICIES.map((ap) => (
                        <SelectItem key={ap} value={ap}>{t(`engineering.aiPolicy.${ap}`)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-xs">
                <span>{t("engineering.fields.pinnedForAi")}</span>
                <Switch checked={pinnedForAi} onCheckedChange={setPinnedForAi} />
              </div>
            </>
          ) : (
            <>
              <div className="grid gap-2">
                <Label>{td("targetDoc")}</Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={appendQuery}
                    onChange={(e) => setAppendQuery(e.target.value)}
                    placeholder={td("searchTargetDoc")}
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                <div className="max-h-44 divide-y overflow-y-auto rounded-md border bg-card">
                  {appendableDocs.length === 0 ? (
                    <p className="px-3 py-4 text-center text-xs text-muted-foreground">{td("noAppendableDocs")}</p>
                  ) : (
                    appendableDocs.map((p) => {
                      const active = targetDocId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setTargetDocId(p.id)}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors",
                            active ? "bg-primary/10 text-foreground" : "hover:bg-muted/50",
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: p.depth * 10 }}>
                            {p.docNo && (
                              <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
                                {p.docNo}
                              </span>
                            )}
                            <span className="truncate font-medium">{p.title}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              {t(`engineering.aiPolicy.${p.aiPolicy}`)}
                            </span>
                            {active && <Check className="size-3.5 text-primary" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">{td("appendHint")}</p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="distill-heading">{td("sectionHeading")}</Label>
                <Input id="distill-heading" value={heading} onChange={(e) => setHeading(e.target.value)} maxLength={200} />
              </div>
            </>
          )}

          <div className="grid gap-1.5">
            <Label htmlFor="distill-md">{td("contentLabel")}</Label>
            <Textarea
              id="distill-md"
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              rows={7}
              placeholder={td("contentPlaceholder")}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">{td("contentHint")}</p>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button
            type="submit"
            form="distill-task-doc"
            disabled={pending || (mode === "create" ? !title.trim() : !targetDocId)}
          >
            {pending && <Loader2 className="animate-spin" />}
            {td("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
