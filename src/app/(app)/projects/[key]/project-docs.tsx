"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useAppData } from "@/components/app-data";
import {
  FileText,
  FolderTree,
  FolderPlus,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  TableProperties,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RelativeTime } from "@/components/date-label";
import { CreateDocDialog, type CreateDocDefaults } from "@/components/docs/create-doc-dialog";
import { DocLintDialogButton } from "@/components/docs/doc-lint-dialog";
import {
  DocAiPolicyBadge,
  DocDisciplineBadge,
  DocNoBadge,
  DocRevisionBadge,
  DocStatusBadge,
  DocTypeBadge,
} from "@/components/docs/doc-badges";
import { indexTree } from "@/components/docs/tree";
import { EmptyState } from "@/components/empty-state";
import { DOC_STATUSES, DOC_TYPES, formatDisciplineLabel, type DocDiscipline, type DocStatus, type DocType } from "@/lib/doc-engineering";
import { api } from "@/lib/api-client";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import type { ProjectDocRegisterRow } from "@/server/services/docs";

const ALL = "__all__";

export function ProjectDocs({
  projectId,
  projectKey,
  nodes,
  canCreate,
}: {
  projectId: number;
  projectKey: string;
  nodes: ProjectDocRegisterRow[];
  canCreate: boolean;
}) {
  const t = useTranslations("projects.docsTab");
  const td = useTranslations("docs");
  const te = useTranslations("docs.engineering");
  const locale = useLocale();
  const { meta } = useAppData();
  const disciplineOptions = useMemo(() => {
    const used = new Set(nodes.map((n) => n.discipline).filter(Boolean));
    return meta.disciplines.filter((d) => d.isActive || used.has(d.code));
  }, [meta.disciplines, nodes]);
  const tc = useTranslations("common");
  const router = useRouter();
  const apiError = useApiError();

  const [mode, setMode] = useState<"tree" | "register">("tree");
  const [initializing, setInitializing] = useState(false);
  const [q, setQ] = useState("");
  const [docType, setDocType] = useState<DocType | "">("");
  const [discipline, setDiscipline] = useState<DocDiscipline | "">("");
  const [docStatus, setDocStatus] = useState<DocStatus | "">("");
  const [baselinesOnly, setBaselinesOnly] = useState(false);
  const [pinnedOnly, setPinnedOnly] = useState(false);

  const [create, setCreate] = useState<{ open: boolean; defaults: CreateDocDefaults; nonce: number }>({
    open: false,
    defaults: { scope: "project", projectId },
    nonce: 0,
  });

  const hasFilters = !!(q.trim() || docType || discipline || docStatus || baselinesOnly || pinnedOnly);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return nodes.filter((n) => {
      if (baselinesOnly && !(n.docType === "baseline" && n.docStatus === "effective")) return false;
      if (pinnedOnly && !n.pinnedForAi) return false;
      if (docType && n.docType !== docType) return false;
      if (discipline && n.discipline !== discipline) return false;
      if (docStatus && n.docStatus !== docStatus) return false;
      if (kw) {
        const hay = `${n.title} ${n.docNo ?? ""} ${n.sourceParty ?? ""} ${n.revision ?? ""}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [nodes, q, docType, discipline, docStatus, baselinesOnly, pinnedOnly]);

  const { byParent, roots } = useMemo(() => indexTree(filtered), [filtered]);
  const top = roots.get(`project:${projectId}`) ?? [];

  const openCreate = (parentId?: number) =>
    setCreate((s) => ({ open: true, defaults: { scope: "project", projectId, parentId }, nonce: s.nonce + 1 }));

  function clearFilters() {
    setQ("");
    setDocType("");
    setDiscipline("");
    setDocStatus("");
    setBaselinesOnly(false);
    setPinnedOnly(false);
  }

  async function initSkeleton() {
    setInitializing(true);
    try {
      const res = await api<{ created: number; skipped: number }>(`/projects/${encodeURIComponent(projectKey)}/docs/init-skeleton`, {
        method: "POST",
      });
      toast.success(t("skeletonDone", { created: res.created, skipped: res.skipped }));
      router.refresh();
    } catch (err) {
      apiError.show(err);
    } finally {
      setInitializing(false);
    }
  }

  const renderTree = (list: ProjectDocRegisterRow[], depth: number): React.ReactNode =>
    list.map((n) => {
      const superseded = n.docStatus === "superseded";
      const kids = (byParent.get(n.id) ?? []) as ProjectDocRegisterRow[];
      return (
        <li key={n.id}>
          <div className={cn("group flex items-center gap-2 rounded-lg pr-2 hover:bg-muted/50", superseded && "opacity-65")} style={{ paddingLeft: 12 + depth * 20 }}>
            <Link href={`/docs/${n.id}`} className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 py-2 text-sm">
              {n.pinnedForAi ? (
                <Sparkles className="size-4 shrink-0 text-agent" />
              ) : (
                <FileText className="size-4 shrink-0 text-muted-foreground" />
              )}
              <DocNoBadge docNo={n.docNo} />
              <span className={cn("truncate font-medium", superseded && "line-through text-muted-foreground")}>{n.title}</span>
              <DocRevisionBadge revision={n.revision} />
              <DocTypeBadge docType={n.docType} />
              {n.docStatus !== "effective" && <DocStatusBadge status={n.docStatus} />}
              {n.aiPolicy !== "editable" && <DocAiPolicyBadge policy={n.aiPolicy} />}
            </Link>
            {n.linkedTaskCount > 0 && (
              <span className="hidden rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-block">
                {t("tasksCount", { count: n.linkedTaskCount })}
              </span>
            )}
            <RelativeTime date={n.updatedAt} className="hidden text-xs text-muted-foreground sm:block" />
            {canCreate && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => openCreate(n.id)}
                aria-label={td("newSub")}
                title={td("newSub")}
              >
                <Plus />
              </Button>
            )}
          </div>
          {kids.length > 0 && <ul>{renderTree(kids, depth + 1)}</ul>}
        </li>
      );
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-muted/50 p-0.5">
            <button
              type="button"
              onClick={() => setMode("tree")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                mode === "tree" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <FolderTree className="size-3.5" />
              {t("viewTree")}
            </button>
            <button
              type="button"
              onClick={() => setMode("register")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                mode === "register" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <TableProperties className="size-3.5" />
              {t("viewRegister")}
            </button>
          </div>
          <p className="text-xs text-muted-foreground tabular">
            {hasFilters ? t("filteredCount", { shown: filtered.length, total: nodes.length }) : td("pages", { count: nodes.length })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DocLintDialogButton defaultProjectKey={projectKey} />
          {canCreate && (
            <>
              <Button variant="outline" size="sm" onClick={() => void initSkeleton()} disabled={initializing}>
                {initializing ? <Loader2 className="animate-spin" /> : <FolderPlus />}
                {t("initSkeleton")}
              </Button>
              <Button size="sm" onClick={() => openCreate()}>
                <Plus />
                {t("new")}
              </Button>
            </>
          )}
        </div>
      </div>

      {nodes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("filterPlaceholder")}
              className="h-8 pl-8 text-xs"
            />
          </div>
          <Select value={docType || ALL} onValueChange={(v) => setDocType(v === ALL ? "" : (v as DocType))}>
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue placeholder={te("fields.docType")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t("allTypes")}</SelectItem>
              {DOC_TYPES.map((dt) => (
                <SelectItem key={dt} value={dt}>{te(`docType.${dt}`)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={discipline || ALL} onValueChange={(v) => setDiscipline(v === ALL ? "" : (v as DocDiscipline))}>
            <SelectTrigger className="h-8 w-36 text-xs">
              <SelectValue placeholder={te("fields.discipline")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t("allDisciplines")}</SelectItem>
              {disciplineOptions.map((ds) => (
                <SelectItem key={ds.code} value={ds.code}>{formatDisciplineLabel(ds, locale)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={docStatus || ALL} onValueChange={(v) => setDocStatus(v === ALL ? "" : (v as DocStatus))}>
            <SelectTrigger className="h-8 w-32 text-xs">
              <SelectValue placeholder={te("fields.docStatus")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t("allStatuses")}</SelectItem>
              {DOC_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>{te(`docStatus.${st}`)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant={baselinesOnly ? "secondary" : "outline"}
            size="sm"
            className="h-8 text-xs"
            onClick={() => setBaselinesOnly((v) => !v)}
          >
            <ShieldCheck className="size-3.5" />
            {t("onlyBaselines")}
          </Button>
          <Button
            type="button"
            variant={pinnedOnly ? "secondary" : "outline"}
            size="sm"
            className={cn("h-8 text-xs", pinnedOnly && "border-agent/40 bg-agent/10 text-agent")}
            onClick={() => setPinnedOnly((v) => !v)}
          >
            <Sparkles className="size-3.5 text-agent" />
            {t("onlyAiPinned")}
          </Button>
          {hasFilters && (
            <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={clearFilters}>
              <X className="size-3.5" />
              {tc("clearFilters")}
            </Button>
          )}
        </div>
      )}

      {nodes.length === 0 ? (
        <EmptyState
          icon={FileText}
          description={t("empty")}
          action={
            canCreate ? (
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="outline" size="sm" onClick={() => void initSkeleton()} disabled={initializing}>
                  {initializing ? <Loader2 className="animate-spin" /> : <FolderPlus />}
                  {t("initSkeleton")}
                </Button>
                <Button size="sm" onClick={() => openCreate()}>
                  <Plus />
                  {t("new")}
                </Button>
              </div>
            ) : undefined
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Search} description={td("empty.search")} action={<Button variant="outline" size="sm" onClick={clearFilters}>{tc("clearFilters")}</Button>} />
      ) : mode === "tree" ? (
        <ul className="vx-stagger rounded-xl border bg-card p-1.5">{renderTree(top as ProjectDocRegisterRow[], 0)}</ul>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-32">{t("columns.docNo")}</TableHead>
                <TableHead className="min-w-56">{t("columns.title")}</TableHead>
                <TableHead className="w-28">{t("columns.docType")}</TableHead>
                <TableHead className="w-28">{t("columns.discipline")}</TableHead>
                <TableHead className="w-20">{t("columns.revision")}</TableHead>
                <TableHead className="w-24">{t("columns.docStatus")}</TableHead>
                <TableHead className="w-32">{t("columns.sourceParty")}</TableHead>
                <TableHead className="w-28">{t("columns.aiPolicy")}</TableHead>
                <TableHead className="w-24 text-right">{t("columns.linkedTasks")}</TableHead>
                <TableHead className="w-28 text-right">{t("columns.updatedAt")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((n) => (
                <TableRow key={n.id} className={cn(n.docStatus === "superseded" && "opacity-65")}>
                  <TableCell className="font-mono text-xs">{n.docNo ? <DocNoBadge docNo={n.docNo} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell>
                    <Link href={`/docs/${n.id}`} className="flex items-center gap-1.5 text-sm font-medium hover:text-primary hover:underline">
                      {n.pinnedForAi && <Sparkles className="size-3.5 shrink-0 text-agent" />}
                      <span className={cn("truncate", n.docStatus === "superseded" && "line-through text-muted-foreground")}>{n.title}</span>
                    </Link>
                  </TableCell>
                  <TableCell>{n.docType ? <DocTypeBadge docType={n.docType} /> : <span className="text-xs text-muted-foreground">—</span>}</TableCell>
                  <TableCell>{n.discipline ? <DocDisciplineBadge discipline={n.discipline} /> : <span className="text-xs text-muted-foreground">—</span>}</TableCell>
                  <TableCell>{n.revision ? <DocRevisionBadge revision={n.revision} /> : <span className="text-xs text-muted-foreground">—</span>}</TableCell>
                  <TableCell><DocStatusBadge status={n.docStatus} /></TableCell>
                  <TableCell className="max-w-32 truncate text-xs text-muted-foreground">{n.sourceParty || "—"}</TableCell>
                  <TableCell><DocAiPolicyBadge policy={n.aiPolicy} /></TableCell>
                  <TableCell className="text-right font-mono text-xs tabular">{n.linkedTaskCount}</TableCell>
                  <TableCell className="text-right text-xs text-muted-foreground">
                    <RelativeTime date={n.updatedAt} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <CreateDocDialog key={create.nonce} open={create.open} defaults={create.defaults} onOpenChange={(o) => setCreate((s) => ({ ...s, open: o }))} />
    </div>
  );
}
