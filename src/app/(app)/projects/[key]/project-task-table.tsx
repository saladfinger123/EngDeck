"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Columns3, Download, Maximize2, MoveHorizontal, Inbox, ListTree, Loader2, Plus, RotateCcw, SearchX, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DueDate } from "@/components/date-label";
import { EmptyState } from "@/components/empty-state";
import { ImportTasksDialog, TaskBulkBar } from "@/components/import-tasks-dialog";
import { DocDisciplineBadge } from "@/components/docs/doc-badges";
import { PriorityIcon, StatusBadge, TypeIcon } from "@/components/task-badges";
import { UserAvatar } from "@/components/user-avatar";
import { useAppData } from "@/components/app-data";
import type { CustomFieldDef } from "@/server/services/custom-fields";
import type { TaskDTO } from "@/server/services/tasks";
import { api } from "@/lib/api-client";
import { metaLabel } from "@/lib/labels";
import { useApiError } from "@/lib/use-api-error";
import { cn } from "@/lib/utils";
import { useUrlState } from "../../tasks/use-url-state";
import { ProjectTaskPreview } from "./project-task-preview";
import { ProjectTaskHeaderMenu } from "./project-task-header-menu";
import { SELECT_COL_WIDTH, clampColumnWidth, computeMaximizeTitleWidths, defaultColumnWidth } from "./column-widths";
import type { HeaderFacets, HeaderFilters } from "./task-header-filters";

const DEFAULT_COLUMNS = ["key", "title", "status", "priority", "assignee", "due", "followUp"];

function measureCellRequiredWidth(cell: HTMLTableCellElement, isHeader: boolean): number {
  const style = window.getComputedStyle(cell);
  const borderX = (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0);
  const chrome = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0) + borderX;
  const range = document.createRange();
  try {
    if (isHeader) {
      const label = cell.querySelector<HTMLElement>(":scope > span");
      let contentWidth = 0;
      if (label) {
        range.selectNodeContents(label);
        contentWidth = Math.max(range.getBoundingClientRect().width, label.scrollWidth > label.clientWidth ? label.scrollWidth : 0);
      }
      return Math.ceil(chrome + contentWidth + 2);
    }
    range.selectNodeContents(cell);
    let contentWidth = range.getBoundingClientRect().width;
    let maxChildOverflow = 0;
    for (const el of cell.querySelectorAll<HTMLElement>("*")) {
      if (el.scrollWidth > el.clientWidth + 1) {
        maxChildOverflow = Math.max(maxChildOverflow, el.scrollWidth - el.clientWidth);
      }
    }
    contentWidth += maxChildOverflow;
    const cellScrollRequired = cell.scrollWidth > cell.clientWidth + 1 ? cell.scrollWidth + borderX : 0;
    return Math.ceil(Math.max(chrome + contentWidth, cellScrollRequired) + 2);
  } finally {
    range.detach();
  }
}

type Props = {
  tasks: TaskDTO[];
  contextParents?: TaskDTO[];
  canEdit?: boolean;
  total: number;
  page: number;
  pageSize: number;
  filtered: boolean;
  projectKey: string;
  hierarchy: boolean;
  customFields: CustomFieldDef[];
  headerFilters: HeaderFilters;
  headerFacets: HeaderFacets;
  hasHeaderFilters: boolean;
};

type DisplayRow = { task: TaskDTO; depth: number; hasChildren: boolean; parentMissing: boolean; isContext: boolean };

function arrangeTasks(tasks: TaskDTO[], hierarchy: boolean, collapsed: Set<number>, contextParents: TaskDTO[] = []): DisplayRow[] {
  if (!hierarchy) return tasks.map((task) => ({ task, depth: 0, hasChildren: false, parentMissing: false, isContext: false }));
  const realIds = new Set(tasks.map((t) => t.id));
  const combined = [...tasks, ...contextParents.filter((c) => !realIds.has(c.id))];
  const byId = new Map(combined.map((task) => [task.id, task]));
  const children = new Map<number, TaskDTO[]>();
  for (const task of combined) {
    if (task.parentId != null && byId.has(task.parentId) && task.parentId !== task.id) {
      const group = children.get(task.parentId) ?? [];
      group.push(task);
      children.set(task.parentId, group);
    }
  }
  const result: DisplayRow[] = [];
  const visited = new Set<number>();
  function visit(task: TaskDTO, depth: number, hidden: boolean) {
    if (visited.has(task.id)) return;
    visited.add(task.id);
    if (!hidden) result.push({
      task,
      depth,
      hasChildren: (children.get(task.id)?.length ?? 0) > 0,
      parentMissing: task.parentId != null && !byId.has(task.parentId),
      isContext: !realIds.has(task.id),
    });
    for (const child of children.get(task.id) ?? []) visit(child, depth + 1, hidden || collapsed.has(task.id));
  }
  for (const task of combined) {
    if (task.parentId == null || !byId.has(task.parentId)) visit(task, 0, false);
  }
  for (const task of combined) visit(task, 0, false);
  return result;
}

function formatDate(value: string | Date | null, locale: string) {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value.length === 10 ? value + "T12:00:00" : value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}

export function ProjectTaskTable({ tasks, contextParents = [], canEdit = false, total, page, pageSize, filtered, projectKey, hierarchy, customFields, headerFilters, headerFacets, hasHeaderFilters }: Props) {
  const router = useRouter();
  const apiError = useApiError();
  const [inlineParentKey, setInlineParentKey] = useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = useState("");
  const [inlinePending, setInlinePending] = useState(false);
  const t = useTranslations();
  const locale = useLocale();
  const { me, users } = useAppData();
  const { params, update, pending } = useUrlState();
  const [activeHeaderFilters, setActiveHeaderFilters] = useState(headerFilters);
  const headerFilterRef = useRef(headerFilters);
  const expectedHeaderQuery = useRef<string | null>(null);
  useEffect(() => {
    const incoming = params.get("hf") ?? "";
    if (expectedHeaderQuery.current !== null && incoming !== expectedHeaderQuery.current) return;
    expectedHeaderQuery.current = null;
    headerFilterRef.current = headerFilters;
    queueMicrotask(() => setActiveHeaderFilters(headerFilters));
  }, [headerFilters, params]);
  const storageKey = "engdeck:project-columns:" + me.id + ":" + projectKey;
  const legacyStorageKey = "vertex:project-columns:" + me.id + ":" + projectKey;
  const [selected, setSelected] = useState<string[]>(DEFAULT_COLUMNS);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const [widthsLoaded, setWidthsLoaded] = useState(false);
  const [widthStorageError, setWidthStorageError] = useState(false);
  const widthKey = "engdeck:project-task-column-widths:" + me.id + ":" + projectKey;
  const legacyWidthKey = "vertex:project-task-column-widths:" + me.id + ":" + projectKey;
  const resizeRef = useRef<{ pointerId: number; id: string; startX: number; startWidth: number; widths: Record<string, number> } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [preview, setPreview] = useState<TaskDTO | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [viewStateError, setViewStateError] = useState(false);
  const tableViewport = useRef<HTMLDivElement>(null);
  const viewStateKey = "engdeck:project-task-view:" + me.id + ":" + projectKey + ":" + params.toString();
  const legacyViewStateKey = "vertex:project-task-view:" + me.id + ":" + projectKey + ":" + params.toString();
  const returnHref = "/projects/" + encodeURIComponent(projectKey) + "?" + params.toString();

  const standardColumns = useMemo(() => [
    { id: "key", label: t("tasks.columns.key"), fieldKey: undefined as string | undefined },
    { id: "title", label: t("tasks.columns.title"), fieldKey: undefined as string | undefined },
    { id: "status", label: t("tasks.columns.status"), fieldKey: undefined as string | undefined },
    { id: "priority", label: t("tasks.columns.priority"), fieldKey: undefined as string | undefined },
    { id: "assignee", label: t("tasks.columns.assignee"), fieldKey: undefined as string | undefined },
    { id: "reviewer", label: t("tasks.fields.reviewer"), fieldKey: undefined as string | undefined },
    { id: "type", label: t("tasks.fields.type"), fieldKey: undefined as string | undefined },
    { id: "discipline", label: t("tasks.columns.discipline"), fieldKey: undefined as string | undefined },
    { id: "externalParty", label: t("tasks.fields.externalParty"), fieldKey: undefined as string | undefined },
    { id: "milestone", label: t("tasks.fields.milestone"), fieldKey: undefined as string | undefined },
    { id: "start", label: t("tasks.fields.startDate"), fieldKey: undefined as string | undefined },
    { id: "due", label: t("tasks.columns.due"), fieldKey: undefined as string | undefined },
    { id: "followUp", label: t("tasks.columns.followUp"), fieldKey: undefined as string | undefined },
    { id: "waitingSince", label: t("tasks.fields.waitingSince"), fieldKey: undefined as string | undefined },
    { id: "created", label: t("tasks.fields.created"), fieldKey: undefined as string | undefined },
    { id: "updated", label: t("tasks.columns.updated"), fieldKey: undefined as string | undefined },
    { id: "parent", label: t("tasks.table.parent"), fieldKey: undefined as string | undefined },
  ], [t]);

  const customColumnItems = useMemo(
    () => customFields.map((field) => ({ id: "custom:" + field.id, label: field.name, fieldKey: field.key })),
    [customFields],
  );

  const available = useMemo(() => [...standardColumns, ...customColumnItems], [standardColumns, customColumnItems]);
  const validIds = available.map((column) => column.id).join(",");

  const normalizeColumnsList = useMemo(() => {
    const valid = new Set(validIds.split(","));
    const byFieldKey = new Map(customFields.map((f) => [f.key, "custom:" + f.id]));
    return (rawList: unknown[]): string[] => {
      const normalized = rawList
        .filter((id): id is string => typeof id === "string")
        .map((id) => {
          if (valid.has(id)) return id;
          if (id.startsWith("custom:") && byFieldKey.has(id.slice(7))) return byFieldKey.get(id.slice(7))!;
          if (byFieldKey.has(id)) return byFieldKey.get(id)!;
          return null;
        })
        .filter((id): id is string => id !== null && id !== "title");
      return ["title", ...new Set(normalized)];
    };
  }, [validIds, customFields]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const saved = window.localStorage.getItem(storageKey) ?? window.localStorage.getItem(legacyStorageKey);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setSelected(normalizeColumnsList(parsed));
          }
        }
      } catch {
        setStorageError(true);
      }
      setLoaded(true);
    });
    return () => { active = false; };
  }, [storageKey, legacyStorageKey, normalizeColumnsList]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ projectKey?: string; columns?: unknown[] }>).detail;
      if (!detail || detail.projectKey?.toUpperCase() !== projectKey.toUpperCase()) return;
      if (Array.isArray(detail.columns)) {
        setSelected(normalizeColumnsList(detail.columns));
      }
    };
    window.addEventListener("engdeck:apply-saved-view-columns", handler);
    return () => window.removeEventListener("engdeck:apply-saved-view-columns", handler);
  }, [projectKey, normalizeColumnsList]);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(selected));
      queueMicrotask(() => setStorageError(false));
    } catch {
      queueMicrotask(() => setStorageError(true));
    }
  }, [loaded, selected, storageKey]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const saved = window.localStorage.getItem(widthKey) ?? window.localStorage.getItem(legacyWidthKey);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            const valid = new Set(validIds.split(","));
            const widths: Record<string, number> = {};
            for (const [id, value] of Object.entries(parsed)) {
              if (valid.has(id) && typeof value === "number" && Number.isFinite(value)) widths[id] = clampColumnWidth(id, value);
            }
            setColumnWidths(widths);
          }
        }
      } catch {
        setWidthStorageError(true);
      }
      setWidthsLoaded(true);
    });
    return () => { active = false; };
  }, [widthKey, legacyWidthKey, validIds]);

  useEffect(() => {
    if (!widthsLoaded) return;
    try {
      window.localStorage.setItem(widthKey, JSON.stringify(columnWidths));
      queueMicrotask(() => setWidthStorageError(false));
    } catch {
      queueMicrotask(() => setWidthStorageError(true));
    }
  }, [widthsLoaded, columnWidths, widthKey]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const raw = window.sessionStorage.getItem(viewStateKey) ?? window.sessionStorage.getItem(legacyViewStateKey);
        if (!raw) return;
        const saved = JSON.parse(raw) as { collapsed?: number[]; scrollY?: number; scrollLeft?: number };
        if (Array.isArray(saved.collapsed)) setCollapsed(new Set(saved.collapsed.filter(Number.isInteger)));
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (!active) return;
          if (Number.isFinite(saved.scrollY)) window.scrollTo(0, saved.scrollY!);
          const table = tableViewport.current?.querySelector('[data-slot="table-container"]');
          if (table && Number.isFinite(saved.scrollLeft)) table.scrollLeft = saved.scrollLeft!;
        }));
      } catch {
        setViewStateError(true);
      }
    });
    return () => { active = false; };
  }, [viewStateKey, legacyViewStateKey]);

  function saveViewState() {
    try {
      const table = tableViewport.current?.querySelector('[data-slot="table-container"]');
      window.sessionStorage.setItem(viewStateKey, JSON.stringify({ collapsed: [...collapsed], scrollY: window.scrollY, scrollLeft: table?.scrollLeft ?? 0 }));
    } catch {
      setViewStateError(true);
    }
  }

  const visible = available.filter((column) => column.id === "title" || selected.includes(column.id));
  const combinedForBranch = useMemo(() => {
    const realIds = new Set(tasks.map((t) => t.id));
    return [...tasks, ...contextParents.filter((c) => !realIds.has(c.id))];
  }, [tasks, contextParents]);
  const branchIds = useMemo(() => {
    const parentIds = new Set(combinedForBranch.map((task) => task.parentId));
    return combinedForBranch.filter((task) => parentIds.has(task.id)).map((task) => task.id);
  }, [combinedForBranch]);
  const allExpanded = branchIds.every((id) => !collapsed.has(id));
  const rows = useMemo(() => arrangeTasks(tasks, hierarchy, collapsed, contextParents), [tasks, hierarchy, collapsed, contextParents]);
  const pageIds = useMemo(() => rows.filter((row) => !row.isContext).map((row) => row.task.id), [rows]);
  const selectedList = useMemo(() => pageIds.filter((id) => selectedIds.has(id)), [pageIds, selectedIds]);
  const allOnPage = pageIds.length > 0 && selectedList.length === pageIds.length;
  const someOnPage = selectedList.length > 0 && !allOnPage;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const tableWidth = SELECT_COL_WIDTH + visible.reduce((width, column) => width + (columnWidths[column.id] ?? defaultColumnWidth(column.id)), 0);

  const exportParams = new URLSearchParams(params.toString());
  for (const k of ["page", "pageSize", "tab", "view", "hierarchy", "hf", "sv"]) exportParams.delete(k);
  exportParams.set("project", projectKey);
  exportParams.set("scope", "all");
  exportParams.set("locale", locale);
  const exportHref = `/api/v1/tasks/export?${exportParams.toString()}`;

  function toggleAll() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPage) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }

  function toggleOne(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function setHeaderFilter(id: string, value: string | null) {
    const current = headerFilterRef.current[id] ?? [];
    const values = value === null ? [] : current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
    const next = { ...headerFilterRef.current };
    if (values.length) next[id] = values;
    else delete next[id];
    headerFilterRef.current = next;
    setActiveHeaderFilters(next);
    const encoded = Object.keys(next).length ? JSON.stringify(next) : "";
    expectedHeaderQuery.current = encoded;
    update({ hf: encoded || null });
  }

  function toggleColumn(id: string) {
    if (id === "title") return;
    setSelected((current) => current.includes(id) ? current.filter((column) => column !== id) : [...current, id]);
  }

  function measureWidths() {
    const heads = tableViewport.current?.querySelectorAll<HTMLTableCellElement>("thead th");
    return Object.fromEntries(visible.map((column, index) => [column.id, Math.round(heads?.[index + 1]?.getBoundingClientRect().width ?? columnWidths[column.id] ?? defaultColumnWidth(column.id))])) as Record<string, number>;
  }

  function maximizeTitleWidth() {
    const root = tableViewport.current;
    const container = root?.querySelector<HTMLElement>('[data-slot="table-container"]');
    if (!root || !container) return;
    const heads = root.querySelectorAll<HTMLTableCellElement>("thead th");
    const bodyRows = root.querySelectorAll<HTMLTableRowElement>("tbody tr");
    const expectedCellCount = visible.length + 1;
    const measuredWidths: Record<string, number> = {};

    visible.forEach((column, index) => {
      if (column.id === "title") return;
      const cellIndex = index + 1;
      let required = heads[cellIndex] ? measureCellRequiredWidth(heads[cellIndex], true) : defaultColumnWidth(column.id);
      for (const row of bodyRows) {
        if (row.cells.length !== expectedCellCount) continue;
        const cellEl = row.cells[cellIndex];
        if (cellEl) required = Math.max(required, measureCellRequiredWidth(cellEl, false));
      }
      measuredWidths[column.id] = required;
    });

    const computed = computeMaximizeTitleWidths({
      visibleIds: visible.map((column) => column.id),
      containerWidth: container.clientWidth,
      measuredWidths,
    });
    setColumnWidths((prev) => ({ ...prev, ...computed }));
    container.scrollLeft = 0;
  }

  function startResize(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const widths = measureWidths();
    resizeRef.current = { pointerId: event.pointerId, id, startX: event.clientX, startWidth: widths[id], widths };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveResize(event: ReactPointerEvent<HTMLButtonElement>) {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    const delta = event.clientX - resize.startX;
    if (Math.abs(delta) < 2) return;
    setColumnWidths({ ...resize.widths, [resize.id]: clampColumnWidth(resize.id, resize.startWidth + delta) });
  }

  function endResize(event: ReactPointerEvent<HTMLButtonElement>) {
    if (resizeRef.current?.pointerId !== event.pointerId) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function resizeWithKeyboard(event: ReactKeyboardEvent<HTMLButtonElement>, id: string) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const widths = measureWidths();
    const step = event.shiftKey ? 20 : 10;
    setColumnWidths({ ...widths, [id]: clampColumnWidth(id, widths[id] + (event.key === "ArrowRight" ? step : -step)) });
  }

  function toggleBranch(id: number) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function customValue(task: TaskDTO, field: CustomFieldDef) {
    const raw = task.customFields?.[field.key];
    if (raw == null || raw === "") return "—";
    if (field.type === "select") return field.options?.find((item) => item.value === raw)?.label ?? String(raw);
    if (field.type === "multi_select" && Array.isArray(raw)) {
      return raw.map((value) => field.options?.find((item) => item.value === value)?.label ?? String(value)).join(", ") || "—";
    }
    if (field.type === "user") return users.find((user) => user.id === Number(raw))?.displayName ?? "—";
    if (field.type === "date") return formatDate(String(raw), locale);
    return typeof raw === "object" ? JSON.stringify(raw) : String(raw);
  }

  function cell(row: DisplayRow, id: string) {
    const task = row.task;
    const closed = task.status.category === "done" || task.status.category === "cancelled";
    if (id === "key") return <span className="font-mono text-xs text-muted-foreground">{task.key}</span>;
    if (id === "title") return (
      <div className="min-w-0">
        <div className={cn("group/row flex min-w-0 items-center gap-1.5", hierarchy && row.depth > 0 && "border-s border-border/70 ps-2")} style={hierarchy && row.depth > 0 ? { marginInlineStart: Math.min(row.depth, 8) * 16 } : undefined}>
          {hierarchy && (row.hasChildren ? (
            <button type="button" className="flex size-6 shrink-0 items-center justify-center rounded hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" aria-label={t("tasks.table.toggleChildren", { title: task.title })} aria-expanded={!collapsed.has(task.id)} onClick={(event) => { event.stopPropagation(); toggleBranch(task.id); }}>
              <ChevronDown className={cn("size-4 transition-transform", collapsed.has(task.id) && "-rotate-90")} />
            </button>
          ) : <span className="w-4 shrink-0" aria-hidden="true" />)}
          <TypeIcon type={task.type} />
          <button type="button" onClick={() => setPreview(task)} className={cn("min-w-0 truncate text-start font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring", closed && "text-muted-foreground line-through decoration-1")} title={task.title}>{task.title}</button>
          {task.discipline && !selected.includes("discipline") && <DocDisciplineBadge discipline={task.discipline} />}
          {task.subtasks && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground tabular" title={t("tasks.table.subtaskProgress", task.subtasks)}>
              <ListTree className="size-3" />
              {task.subtasks.done}/{task.subtasks.total}
              {task.subtasks.overdue > 0 && <span className="size-1.5 rounded-full bg-destructive" title={t("tasks.table.subtaskOverdue", { count: task.subtasks.overdue })} />}
            </span>
          )}
          {canEdit && !row.isContext && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setInlineParentKey(task.key);
                setInlineTitle("");
                if (collapsed.has(task.id)) toggleBranch(task.id);
              }}
              className="hidden size-6 shrink-0 items-center justify-center rounded text-muted-foreground group-hover/row:inline-flex hover:bg-muted hover:text-foreground focus-visible:inline-flex [@media(hover:none)]:inline-flex"
              aria-label={t("tasks.table.addSubtaskInline")}
              title={t("tasks.table.addSubtaskInline")}
            >
              <Plus className="size-3.5" />
            </button>
          )}
        </div>
        {row.isContext && <p className="ps-7 text-[11px] text-muted-foreground">{t("tasks.table.contextParent")}</p>}
        {(!hierarchy || row.parentMissing) && task.parent && (
          <Link href={"/tasks/" + task.parent.key} className="inline-flex max-w-full items-center gap-1 ps-6 text-xs text-muted-foreground hover:text-foreground" title={task.parent.title}>
            <span>↳</span>
            <span className="shrink-0 font-mono">{task.parent.key}</span>
            <span className="truncate">{task.parent.title}</span>
          </Link>
        )}
        {task.latestProgress && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground" title={task.latestProgress.summary}>{t("tasks.plan.latestProgress")}: {task.latestProgress.summary}</p>}
      </div>
    );
    if (id === "status") return <StatusBadge status={task.status} />;
    if (id === "priority") return task.priority ? <span className="inline-flex items-center gap-1.5"><PriorityIcon priority={task.priority} />{metaLabel(t, "priority", task.priority)}</span> : "—";
    if (id === "assignee" || id === "reviewer") {
      const user = id === "assignee" ? task.assignee : task.reviewer;
      return <span className="inline-flex min-w-0 items-center gap-2"><UserAvatar user={user} size="sm" /><span className="truncate">{user?.displayName ?? t("common.unassigned")}</span></span>;
    }
    if (id === "type") return task.type ? <span className="inline-flex items-center gap-1.5"><TypeIcon type={task.type} />{metaLabel(t, "type", task.type)}</span> : "—";
    if (id === "discipline") return task.discipline ? <DocDisciplineBadge discipline={task.discipline} /> : "—";
    if (id === "externalParty") {
      const label = task.externalParty ? (task.externalParty.shortCode || task.externalParty.name) : task.waitingOn;
      return label ? (
        <span className="inline-block max-w-full truncate rounded border bg-secondary px-1.5 py-0.5 text-xs text-secondary-foreground" title={task.externalParty ? `${task.externalParty.name}${task.externalParty.company ? ` · ${task.externalParty.company}` : ""}` : label}>
          {label}
        </span>
      ) : "—";
    }
    if (id === "milestone") return task.milestone?.name ?? "—";
    if (id === "start") return formatDate(task.startDate, locale);
    if (id === "due") return <DueDate date={task.dueDate} closed={closed} />;
    if (id === "followUp") return <DueDate date={closed ? null : task.nextFollowUpDate} closed={closed} />;
    if (id === "waitingSince") return formatDate(task.waitingSince, locale);
    if (id === "created") return formatDate(task.createdAt, locale);
    if (id === "updated") return formatDate(task.updatedAt, locale);
    if (id === "parent") return task.parent ? <Link href={"/tasks/" + task.parent.key} className="font-mono text-xs hover:underline" title={task.parent.title}>{task.parent.key}</Link> : "—";
    const field = customFields.find((item) => "custom:" + item.id === id);
    return field ? customValue(task, field) : "—";
  }

  return (
    <div className={cn("space-y-3 transition-opacity", pending && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="min-h-11 gap-2"><Columns3 className="size-4" />{t("tasks.table.columns")}</Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-2">
            <div className="flex items-center justify-between px-2 pb-1">
              <span className="font-medium">{t("tasks.table.columns")}</span>
              <button type="button" onClick={() => setSelected(DEFAULT_COLUMNS)} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"><RotateCcw className="size-3" />{t("tasks.table.reset")}</button>
            </div>
            <div className="max-h-72 overflow-y-auto overscroll-contain">
              {standardColumns.map((column) => (
                <label key={column.id} className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 hover:bg-muted">
                  <input type="checkbox" checked={column.id === "title" || selected.includes(column.id)} disabled={column.id === "title"} onChange={() => toggleColumn(column.id)} className="size-4 accent-primary" />
                  <span className="min-w-0 truncate">{column.label}</span>
                  {column.id === "title" && <Check className="ms-auto size-3 text-muted-foreground" />}
                </label>
              ))}
              {customColumnItems.length > 0 && (
                <>
                  <p className="mt-2 border-t px-2 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                    {t("tasks.new.customFields")}
                  </p>
                  {customColumnItems.map((column) => (
                    <label key={column.id} className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 hover:bg-muted">
                      <input type="checkbox" checked={selected.includes(column.id)} onChange={() => toggleColumn(column.id)} className="size-4 accent-primary" />
                      <span className="min-w-0 flex-1 truncate">{column.label}</span>
                      {column.fieldKey && (
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{column.fieldKey}</span>
                      )}
                    </label>
                  ))}
                </>
              )}
            </div>
          </PopoverContent>
        </Popover>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="min-h-11 gap-2"><MoveHorizontal className="size-4" />{t("tasks.table.columnWidths")}</Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-3">
            <p className="text-sm leading-6 text-muted-foreground">{t("tasks.table.columnWidthHint")}</p>
            <div className="mt-3 flex flex-col gap-2">
              <Button variant="outline" size="sm" className="w-full" disabled={tasks.length === 0 && !hasHeaderFilters} onClick={maximizeTitleWidth}><Maximize2 className="size-4" />{t("tasks.table.maximizeTitleWidth")}</Button>
              <Button variant="outline" size="sm" className="w-full" onClick={() => setColumnWidths({})}><RotateCcw className="size-4" />{t("tasks.table.resetWidths")}</Button>
            </div>
          </PopoverContent>
        </Popover>
        <Button variant={hierarchy ? "secondary" : "outline"} size="sm" className="min-h-11 gap-2" aria-pressed={hierarchy} onClick={() => update({ hierarchy: hierarchy ? "0" : null })}><ListTree className="size-4" />{t("tasks.table.hierarchy")}</Button>
        {hierarchy && <Button variant="outline" size="sm" className="min-h-11" aria-expanded={allExpanded} disabled={branchIds.length === 0} onClick={() => setCollapsed(allExpanded ? new Set(branchIds) : new Set<number>())}>
          {t(allExpanded ? "tasks.table.collapseAll" : "tasks.table.expandAll")}
        </Button>}
        {hierarchy && total > pageSize && <span className="text-xs text-muted-foreground">{t("tasks.table.pageHint")}</span>}
        {widthStorageError && <span role="status" className="text-xs text-destructive">{t("tasks.table.columnWidthStorageError")}</span>}
        {storageError && <span role="status" className="text-xs text-destructive">{t("tasks.table.storageError")}</span>}
        {viewStateError && <span role="status" className="text-xs text-destructive">{t("tasks.table.viewStateError")}</span>}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="min-h-11 gap-2" asChild>
            <a href={exportHref} download>
              <Download className="size-4" />
              {t("tasks.excel.export")}
            </a>
          </Button>
          <Button variant="outline" size="sm" className="min-h-11 gap-2" onClick={() => setImportOpen(true)}>
            <Upload className="size-4" />
            {t("tasks.excel.import")}
          </Button>
        </div>
      </div>
      {selectedList.length > 0 && (
        <TaskBulkBar
          selectedIds={selectedList}
          projectKey={projectKey}
          onClear={() => setSelectedIds(new Set())}
          onDone={() => setSelectedIds(new Set())}
        />
      )}
      {tasks.length === 0 && !hasHeaderFilters ? <EmptyState icon={filtered ? SearchX : Inbox} title={filtered ? t("tasks.empty.filtered") : undefined} description={filtered ? undefined : t("tasks.empty.all")} /> : (
        <div ref={tableViewport} className="overflow-hidden rounded-xl border bg-card">
          <Table
            className="min-w-full table-fixed"
            style={{ width: tableWidth }}
            containerClassName="overscroll-x-contain [scrollbar-width:thin]"
          >
            <colgroup>
              <col style={{ width: SELECT_COL_WIDTH }} />
              {visible.map((column) => <col key={column.id} style={{ width: columnWidths[column.id] ?? defaultColumnWidth(column.id) }} />)}
            </colgroup>
            <TableHeader><TableRow className="hover:bg-transparent">
              <TableHead className="sticky start-0 z-30 w-11 bg-card ps-4">
                <input
                  type="checkbox"
                  aria-label={t("tasks.bulk.selectAll")}
                  checked={allOnPage}
                  ref={(el) => {
                    if (el) el.indeterminate = someOnPage;
                  }}
                  onChange={toggleAll}
                  className="size-4 cursor-pointer rounded border-input accent-primary"
                />
              </TableHead>
              {visible.map((column) => <TableHead key={column.id} className={cn("group relative whitespace-nowrap pe-14", column.id === "key" && "sticky start-[44px] z-30 bg-card ps-2 shadow-[1px_0_0_0_var(--border)]")}>
                <span className="block truncate">{column.label}</span>
                <ProjectTaskHeaderMenu column={column.label} options={headerFacets[column.id] ?? []} selected={activeHeaderFilters[column.id] ?? []} onToggle={(value) => setHeaderFilter(column.id, value)} onClear={() => setHeaderFilter(column.id, null)} />
                <button type="button" aria-label={t("tasks.table.resizeColumn", { column: column.label })} title={t("tasks.table.columnWidthHint")} aria-keyshortcuts="ArrowLeft ArrowRight" onPointerDown={(event) => startResize(event, column.id)} onPointerMove={moveResize} onPointerUp={endResize} onPointerCancel={endResize} onKeyDown={(event) => resizeWithKeyboard(event, column.id)} className="absolute inset-y-0 end-0 z-10 flex w-6 touch-none cursor-col-resize items-center justify-center rounded-sm hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-2 focus-visible:outline-ring">
                  <span aria-hidden className="h-5 w-px bg-border group-hover:bg-primary" />
                </button>
              </TableHead>)}
            </TableRow></TableHeader>
            <TableBody className="vx-stagger">
              {rows.length === 0 && <TableRow><TableCell colSpan={visible.length + 1} className="py-8 text-center text-muted-foreground">{t("tasks.empty.filtered")}</TableCell></TableRow>}
              {rows.map((row) => {
                const checked = !row.isContext && selectedIds.has(row.task.id);
                return (
                  <Fragment key={row.task.id}>
                    <TableRow data-selected={checked ? "true" : undefined} className={cn("group/tr cursor-pointer", row.isContext && "opacity-65", checked && "bg-primary/5")} onClick={(event) => { if (!(event.target as HTMLElement).closest("a, button, input, label")) setPreview(row.task); }}>
                      <TableCell className={cn("sticky start-0 z-20 ps-4 transition-colors", checked ? "bg-secondary" : "bg-card group-hover/tr:bg-secondary")} onClick={(event) => event.stopPropagation()}>
                        {!row.isContext && (
                          <input
                            type="checkbox"
                            aria-label={t("tasks.bulk.selectRow", { key: row.task.key })}
                            checked={checked}
                            onChange={() => toggleOne(row.task.id)}
                            className="size-4 cursor-pointer rounded border-input accent-primary"
                          />
                        )}
                      </TableCell>
                      {visible.map((column) => (
                        <TableCell
                          key={column.id}
                          className={cn(
                            "truncate",
                            column.id === "key" &&
                              cn(
                                "sticky start-[44px] z-20 ps-2 shadow-[1px_0_0_0_var(--border)] transition-colors",
                                checked ? "bg-secondary" : "bg-card group-hover/tr:bg-secondary",
                              ),
                          )}
                        >
                          {cell(row, column.id)}
                        </TableCell>
                      ))}
                    </TableRow>
                    {inlineParentKey === row.task.key && (
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableCell />
                        <TableCell colSpan={visible.length}>
                          <form
                            className="flex items-center gap-2"
                            style={{ paddingInlineStart: Math.min(row.depth + 1, 8) * 16 }}
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const title = inlineTitle.trim();
                              if (!title || inlinePending) return;
                              setInlinePending(true);
                              try {
                                await api(`/tasks/${row.task.key}/subtasks`, { body: { title } });
                                setInlineTitle("");
                                toast.success(t("tasks.new.created", { key: row.task.key }));
                                router.refresh();
                              } catch (err) {
                                apiError.show(err);
                              } finally {
                                setInlinePending(false);
                              }
                            }}
                          >
                            <Input
                              autoFocus
                              value={inlineTitle}
                              disabled={inlinePending}
                              onChange={(e) => setInlineTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") {
                                  setInlineParentKey(null);
                                  setInlineTitle("");
                                }
                              }}
                              placeholder={t("tasks.table.subtaskPlaceholder")}
                              className="h-8 max-w-md"
                            />
                            {inlinePending && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
                          </form>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span className="tabular">{total > pageSize ? t("common.pagination", { from, to, total }) : t("tasks.count", { count: total })}</span>
        {total > pageSize && <div className="flex gap-1">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) }, { resetPage: false })}><ChevronLeft />{t("common.previous")}</Button>
          <Button variant="outline" size="sm" disabled={to >= total} onClick={() => update({ page: String(page + 1) }, { resetPage: false })}>{t("common.next")}<ChevronRight /></Button>
        </div>}
      </div>
      <ProjectTaskPreview task={preview} returnHref={returnHref} onClose={() => setPreview(null)} onExpand={saveViewState} />
      {importOpen && <ImportTasksDialog projectKey={projectKey} onClose={() => setImportOpen(false)} />}
    </div>
  );
}
