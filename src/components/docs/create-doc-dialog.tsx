"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useAppData } from "@/components/app-data";
import { ChevronDown, ChevronRight, FileText, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  DOC_AI_POLICIES,
  DOC_STATUSES,
  DOC_TEMPLATES,
  DOC_TEMPLATE_KEYS,
  DOC_TYPES,
  formatDisciplineLabel,
  selectableDisciplines,
  type DocAiPolicy,
  type DocDiscipline,
  type DocStatus,
  type DocTemplateKey,
  type DocType,
} from "@/lib/doc-engineering";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import type { DocDTO } from "@/server/services/docs";
import { indexTree, parseSpaceKey, spaceKey, type SpaceRef, type TreeData } from "./tree";

export type CreateDocDefaults = SpaceRef & { parentId?: number | null };

type OrgTemplateListItem = {
  id: number;
  title: string;
  docNo: string | null;
  docType: DocType | null;
  discipline: DocDiscipline | null;
};

const NONE = "__none__";

/**
 * Creates an engineering wiki page with optional template & document control header fields.
 * `onCreated` lets callers (e.g. a task linking a new doc) act on the new id instead.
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
  const locale = useLocale();
  const { meta } = useAppData();
  const tc = useTranslations("common");
  const tcf = useTranslations("customFields");
  const router = useRouter();
  const apiError = useApiError();
  const titleRef = useRef<HTMLInputElement>(null);
  const [fetched, setFetched] = useState<TreeData | null>(null);
  const tree = data ?? fetched;
  const [template, setTemplate] = useState<DocTemplateKey>("blank");
  const [orgTemplates, setOrgTemplates] = useState<OrgTemplateListItem[]>([]);
  const [orgTemplateId, setOrgTemplateId] = useState<number | null>(null);
  const [orgTemplateDoc, setOrgTemplateDoc] = useState<DocDTO | null>(null);
  const [loadingOrgTemplate, setLoadingOrgTemplate] = useState(false);

  const [space, setSpace] = useState(defaults ? spaceKey(defaults) : "org");
  const [parentId, setParentId] = useState<number | null>(defaults?.parentId ?? null);
  const [title, setTitle] = useState("");
  const [docNo, setDocNo] = useState("");
  const [docType, setDocType] = useState<DocType | null>(null);
  const [discipline, setDiscipline] = useState<DocDiscipline | null>(null);
  const [revision, setRevision] = useState("");
  const [docStatus, setDocStatus] = useState<DocStatus>("draft");
  const [sourceParty, setSourceParty] = useState("");
  const [aiPolicy, setAiPolicy] = useState<DocAiPolicy>("editable");
  const [pinnedForAi, setPinnedForAi] = useState(false);
  const [pending, setPending] = useState(false);
  const [showMeta, setShowMeta] = useState(false);
  const [titleTouched, setTitleTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const showTitleError = (titleTouched || submitted) && !title.trim();

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setTitleTouched(false);
      setSubmitted(false);
      setShowMeta(false);
    }
    onOpenChange(nextOpen);
  }

  useEffect(() => {
    if (!open || data || fetched) return;
    api<TreeData>("/docs/tree")
      .then(setFetched)
      .catch(() => undefined);
  }, [open, data, fetched]);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    api<OrgTemplateListItem[]>("/docs?scope=org&limit=50", { signal: ctrl.signal })
      .then(setOrgTemplates)
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [open]);

  const spaces = useMemo(() => {
    if (!tree) return [];
    const activeProjects = tree.spaces.projects.filter((p) => p.status === "active" && p.canCreate);
    const disciplineSpaces = tree.spaces.departments.filter((d) => d.canCreate && (d.hasDocSpace || d.code || tree.nodes.some((n) => n.departmentId === d.id)));
    return [
      ...activeProjects.map((p) => ({ key: `project:${p.id}`, label: `${p.key} · ${p.name}`, group: "project" as const, code: null as string | null })),
      ...disciplineSpaces.map((d) => ({ key: `department:${d.id}`, label: d.name, group: "department" as const, code: d.code })),
      { key: "org", label: t("orgSpace"), group: "org" as const, code: null as string | null },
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

  function applyTemplate(nextKey: DocTemplateKey) {
    const prevDefault = DOC_TEMPLATES[template].defaultTitle;
    const prevOrgTitle = orgTemplateDoc?.title;
    setOrgTemplateId(null);
    setOrgTemplateDoc(null);
    setTemplate(nextKey);
    if (nextKey !== "blank") setShowMeta(true);
    const def = DOC_TEMPLATES[nextKey];
    setDocType(def.docType);
    setDocStatus(def.docStatus);
    setAiPolicy(def.aiPolicy);
    setPinnedForAi(def.pinnedForAi);
    const cur = title.trim();
    if (!cur || (prevDefault && cur === prevDefault) || (prevOrgTitle && cur === prevOrgTitle)) {
      setTitle(def.defaultTitle);
    }
  }

  async function selectOrgTemplate(rawId: string) {
    if (rawId === NONE) {
      setOrgTemplateId(null);
      setOrgTemplateDoc(null);
      return;
    }
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) return;
    const prevDefault = DOC_TEMPLATES[template].defaultTitle;
    const prevOrgTitle = orgTemplateDoc?.title;
    setOrgTemplateId(id);
    setLoadingOrgTemplate(true);
    try {
      const full = await api<DocDTO>(`/docs/${id}`);
      setOrgTemplateDoc(full);
      setShowMeta(true);
      setDocType(full.docType ?? null);
      if (full.discipline) setDiscipline(full.discipline);
      setAiPolicy(full.aiPolicy);
      setPinnedForAi(full.pinnedForAi);
      const cur = title.trim();
      if (!cur || (prevDefault && cur === prevDefault) || (prevOrgTitle && cur === prevOrgTitle)) {
        setTitle(full.title);
      }
    } catch (err) {
      setOrgTemplateId(null);
      setOrgTemplateDoc(null);
      apiError.show(err);
    } finally {
      setLoadingOrgTemplate(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (!title.trim()) {
      titleRef.current?.focus();
      return;
    }
    if (loadingOrgTemplate) return;
    setPending(true);
    try {
      const ref = parseSpaceKey(space);
      const tpl = DOC_TEMPLATES[template];
      const doc = await api<{ id: number }>("/docs", {
        body: {
          title: title.trim(),
          ...ref,
          parentId,
          docNo: docNo.trim() || null,
          docType,
          discipline,
          revision: revision.trim() || null,
          docStatus,
          sourceParty: sourceParty.trim() || null,
          aiPolicy,
          pinnedForAi,
          ...(orgTemplateDoc
            ? orgTemplateDoc.content
              ? { content: orgTemplateDoc.content }
              : {}
            : tpl.markdown
              ? { markdown: tpl.markdown }
              : {}),
        },
      });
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

  const groupLabel = { project: t("spaces.project"), department: t("spaces.department"), org: t("spaces.org") };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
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
              <Label>{t("create.template")}</Label>
              <div className="space-y-1.5">
                <p className="text-[11px] text-muted-foreground">{t("create.templateGroupCore")}</p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {(["blank", "brief", "tq_rfi", "co_claim", "vendor_vdr", "mom"] as const).map((k) => {
                    const selected = orgTemplateId === null && template === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => applyTemplate(k)}
                        className={cn(
                          "rounded-lg border px-2.5 py-1.5 text-start text-xs transition-colors",
                          selected
                            ? "border-primary bg-primary/8 font-medium text-primary"
                            : "border-border bg-card text-foreground/85 hover:bg-muted/60",
                        )}
                      >
                        <span className="block truncate">{t(`templates.${k}`)}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="pt-0.5 text-[11px] text-muted-foreground">{t("create.templateGroupWiki")}</p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {DOC_TEMPLATE_KEYS.filter((k) => k === "wiki_index" || k === "lint_schema" || k === "wiki_log").map((k) => {
                    const selected = orgTemplateId === null && template === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => applyTemplate(k)}
                        className={cn(
                          "rounded-lg border px-2.5 py-1.5 text-start text-xs transition-colors",
                          selected
                            ? "border-agent bg-agent/10 font-medium text-foreground"
                            : "border-border bg-card text-foreground/85 hover:bg-muted/60",
                        )}
                      >
                        <span className="block truncate">{t(`templates.${k}`)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {orgTemplates.length > 0 && (
              <div className="grid gap-1.5">
                <Label htmlFor="doc-org-template" className="flex items-center gap-1.5 text-xs">
                  <FileText className="size-3.5 text-muted-foreground" />
                  {t("create.fromOrgTemplate")}
                </Label>
                <Select value={orgTemplateId ? String(orgTemplateId) : NONE} onValueChange={(v) => void selectOrgTemplate(v)}>
                  <SelectTrigger id="doc-org-template" className="w-full text-xs">
                    <SelectValue placeholder={t("create.fromOrgTemplateNone")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("create.fromOrgTemplateNone")}</SelectItem>
                    {orgTemplates.map((item) => (
                      <SelectItem key={item.id} value={String(item.id)}>
                        {item.docNo ? `${item.docNo} · ${item.title}` : item.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {loadingOrgTemplate && (
                  <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="size-3 animate-spin" />
                    {tc("loading")}
                  </p>
                )}
              </div>
            )}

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

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="doc-space">{t("create.space")}</Label>
                <Select
                  value={space}
                  onValueChange={(v) => {
                    setSpace(v);
                    setParentId(null);
                    const matched = spaces.find((s) => s.key === v);
                    if (matched?.code) {
                      setDiscipline(matched.code);
                    }
                  }}
                >
                  <SelectTrigger id="doc-space" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["project", "department", "org"] as const).map((g) => {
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
              <div className="grid gap-1.5">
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
            </div>

            <div className="rounded-lg border bg-muted/25 p-3">
              <button
                type="button"
                onClick={() => setShowMeta((v) => !v)}
                className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
                aria-expanded={showMeta}
              >
                <span className="flex items-center gap-1.5">
                  {showMeta ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                  {t("engineering.headerTitle")}
                </span>
                <span className="text-[11px] font-normal text-primary">
                  {showMeta ? t("create.hideMeta") : t("create.moreMeta")}
                </span>
              </button>
              {showMeta && (
              <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="doc-no" className="text-xs">{t("engineering.fields.docNo")}</Label>
                  <Input id="doc-no" value={docNo} onChange={(e) => setDocNo(e.target.value)} placeholder="e.g. PJ-TQ-001" maxLength={80} className="h-8 font-mono text-xs" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="doc-rev" className="text-xs">{t("engineering.fields.revision")}</Label>
                  <Input id="doc-rev" value={revision} onChange={(e) => setRevision(e.target.value)} placeholder="Rev 0" maxLength={24} className="h-8 font-mono text-xs" />
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs">{t("engineering.fields.docType")}</Label>
                  <Select value={docType ?? NONE} onValueChange={(v) => setDocType(v === NONE ? null : (v as DocType))}>
                    <SelectTrigger className="h-8 w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{tc("none")}</SelectItem>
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
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor="doc-source" className="text-xs">{t("engineering.fields.sourceParty")}</Label>
                  <Input id="doc-source" value={sourceParty} onChange={(e) => setSourceParty(e.target.value)} placeholder={t("engineering.sourcePlaceholder")} maxLength={120} className="h-8 text-xs" />
                </div>
                <div className="flex items-center justify-between gap-3 rounded-md border bg-background px-2.5 py-2 sm:col-span-2">
                  <div className="flex items-center gap-2 text-xs">
                    <Sparkles className="size-3.5 text-agent" />
                    <span className="font-medium">{t("engineering.fields.pinnedForAi")}</span>
                  </div>
                  <Switch checked={pinnedForAi} onCheckedChange={setPinnedForAi} aria-label={t("engineering.fields.pinnedForAi")} />
                </div>
              </div>
              )}
            </div>
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="create-doc" disabled={pending || !tree || loadingOrgTemplate}>
            {pending && <Loader2 className="animate-spin" />}
            {pending ? tc("creating") : tc("create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
