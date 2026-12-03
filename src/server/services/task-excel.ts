import "server-only";
import ExcelJS from "exceljs";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { resolveDisciplineLabel } from "@/lib/doc-engineering";
import type { Actor } from "../auth";
import { ApiError, notFound } from "../errors";
import { escapeExcelCell, MAX_TASK_DEPTH, validateImportDate } from "../task-excel-utils";
import { enqueueWebhookEvent } from "../webhooks/dispatch";
import { isoDate } from "./common";
import { customFieldsForProject, type CustomFieldDef } from "./custom-fields";
import { setTaskCustomFields } from "./custom-fields";
import { addTaskFollowUp } from "./follow-ups";
import { getTaskMeta, getTaskMetaForProject } from "./meta";
import { notify } from "./notifications";
import { assertCanEditContent } from "./projects";
import { listTasks, updateTask, type ListTasksQuery, type updateTaskInput } from "./tasks";
import type { z } from "zod";

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const MAX_IMPORT_ROWS = 1000;
const EXPORT_LIMIT = 5000;

export type MemberIdentity = {
  id: number;
  username: string;
  displayName: string;
};

/** Parses `[CF:<key>]` or `CF:<key>` custom-field column headers (case-insensitive). */
export function parseCustomFieldHeader(header: string): string | null {
  const cleaned = header.replace(/\*/g, "").trim();
  if (!cleaned) return null;
  const bracketMatch = /\[CF:\s*([a-z][a-z0-9_]{0,59})\s*\]/i.exec(cleaned);
  if (bracketMatch) return bracketMatch[1].toLowerCase();
  const prefixMatch = /^CF:\s*([a-z][a-z0-9_]{0,59})$/i.exec(cleaned);
  if (prefixMatch) return prefixMatch[1].toLowerCase();
  return null;
}

/** Formats a custom-field value for Excel export cells. */
export function formatCustomFieldCellValue(
  def: Pick<CustomFieldDef, "type" | "options">,
  value: unknown,
  memberById?: Map<number, Pick<MemberIdentity, "username" | "displayName">>,
): string | number {
  if (value === null || value === undefined || value === "") return "";
  if (Array.isArray(value) && value.length === 0) return "";
  const optionLabel = (v: string) => def.options?.find((o) => o.value === v)?.label ?? v;
  switch (def.type) {
    case "number": {
      const n = typeof value === "number" ? value : Number(value);
      return Number.isFinite(n) ? n : "";
    }
    case "select":
      return escapeExcelCell(optionLabel(String(value)));
    case "multi_select":
      return escapeExcelCell((Array.isArray(value) ? value : [value]).map((v) => optionLabel(String(v))).join(", "));
    case "user": {
      const uid = Number(value);
      const m = memberById?.get(uid);
      return escapeExcelCell(m ? m.username : String(value));
    }
    case "text":
    case "date":
    default:
      return escapeExcelCell(value);
  }
}

export type CoerceCustomFieldResult =
  | { ok: true; value: unknown }
  | { ok: false; error: "custom_field_invalid" };

export function resolveMemberMatch<T extends MemberIdentity>(
  raw: string,
  memberByUsername: Map<string, T>,
  memberByDisplayName: Map<string, T[]>,
  preferredId?: number | null,
): T | null {
  const norm = raw.replace(/^@/, "").trim().toLowerCase();
  if (!norm) return null;
  const byUser = memberByUsername.get(norm);
  if (byUser) return byUser;
  const byName = memberByDisplayName.get(norm);
  if (!byName || !byName.length) return null;
  if (byName.length === 1) return byName[0];
  if (preferredId != null) {
    const same = byName.find((m) => m.id === preferredId);
    if (same) return same;
  }
  return null;
}

/** Coerces a trimmed Excel cell string into a typed custom-field value. */
export function coerceCustomFieldCellValue(
  def: Pick<CustomFieldDef, "type" | "options">,
  rawText: string,
  ctx?: {
    memberByUsername?: Map<string, MemberIdentity>;
    memberByDisplayName?: Map<string, MemberIdentity[]>;
    preferredUserId?: number | null;
  },
): CoerceCustomFieldResult {
  const trimmed = rawText.trim();
  if (!trimmed) return { ok: true, value: null };
  const options = def.options ?? [];

  const matchOption = (token: string): string | null => {
    const exact = options.find((o) => o.value === token);
    if (exact) return exact.value;
    const low = token.toLowerCase();
    const byValue = options.find((o) => o.value.toLowerCase() === low);
    if (byValue) return byValue.value;
    const byLabel = options.find((o) => o.label.trim().toLowerCase() === low);
    if (byLabel) return byLabel.value;
    return null;
  };

  switch (def.type) {
    case "text":
      if (trimmed.length > 2000) return { ok: false, error: "custom_field_invalid" };
      return { ok: true, value: trimmed };
    case "number": {
      const n = Number(trimmed);
      if (!Number.isFinite(n)) return { ok: false, error: "custom_field_invalid" };
      return { ok: true, value: n };
    }
    case "date":
      if (!validateImportDate(trimmed)) return { ok: false, error: "custom_field_invalid" };
      return { ok: true, value: trimmed };
    case "select": {
      const hit = matchOption(trimmed);
      if (!hit) return { ok: false, error: "custom_field_invalid" };
      return { ok: true, value: hit };
    }
    case "multi_select": {
      const whole = matchOption(trimmed);
      if (whole) return { ok: true, value: [whole] };
      const tokens = trimmed
        .split(/[,;、]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!tokens.length) return { ok: true, value: null };
      const resolved: string[] = [];
      for (const tok of tokens) {
        const hit = matchOption(tok);
        if (!hit) return { ok: false, error: "custom_field_invalid" };
        if (!resolved.includes(hit)) resolved.push(hit);
      }
      return { ok: true, value: resolved };
    }
    case "user": {
      if (!ctx?.memberByUsername) return { ok: false, error: "custom_field_invalid" };
      const hit = resolveMemberMatch(
        trimmed,
        ctx.memberByUsername,
        ctx.memberByDisplayName ?? new Map(),
        ctx.preferredUserId,
      );
      if (!hit) return { ok: false, error: "custom_field_invalid" };
      return { ok: true, value: hit.id };
    }
  }
}

export async function exportTasksWorkbook(actor: Actor, query: ListTasksQuery, locale = "en"): Promise<Buffer> {
  const zh = locale.startsWith("zh");
  const [{ items: tasks }, meta] = await Promise.all([
    listTasks(
      actor,
      { ...query, page: 1, pageSize: EXPORT_LIMIT },
      { maxLimit: EXPORT_LIMIT, includeSubtaskStats: false },
    ),
    getTaskMeta(),
  ]);

  let projectCustomFields: CustomFieldDef[] = [];
  const memberById = new Map<number, MemberIdentity>();
  if (query.project?.trim()) {
    const ref = query.project.trim();
    const [proj] = await db
      .select({ id: schema.projects.id })
      .from(schema.projects)
      .where(/^\d+$/.test(ref) ? eq(schema.projects.id, Number(ref)) : eq(schema.projects.key, ref.toUpperCase()))
      .limit(1);
    if (proj) {
      projectCustomFields = await customFieldsForProject(actor, proj.id);
      if (projectCustomFields.some((f) => f.type === "user")) {
        const members = await db
          .select({ id: schema.users.id, username: schema.users.username, displayName: schema.users.displayName })
          .from(schema.projectMembers)
          .innerJoin(schema.users, eq(schema.users.id, schema.projectMembers.userId))
          .where(eq(schema.projectMembers.projectId, proj.id));
        for (const m of members) memberById.set(m.id, m);
      }
    }
  }

  const closureByTask = new Map<number, string>();
  if (tasks.length) {
    const taskIds = tasks.map((t) => t.id);
    const closures = await db
      .select({ taskId: schema.taskClosures.taskId, result: schema.taskClosures.result })
      .from(schema.taskClosures)
      .where(inArray(schema.taskClosures.taskId, taskIds))
      .orderBy(desc(schema.taskClosures.createdAt), desc(schema.taskClosures.id));
    for (const c of closures) {
      if (!closureByTask.has(c.taskId)) closureByTask.set(c.taskId, c.result);
    }
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = "EngDeck";
  const ws = wb.addWorksheet(zh ? "任务" : "Tasks");
  const baseHeaders = zh
    ? [
        "KEY-N",
        "所属主任务",
        "项目",
        "标题",
        "状态",
        "类型",
        "专业",
        "优先级",
        "负责人",
        "确认人",
        "最新进展",
        "新增跟进",
        "下一步行动",
        "等待对象",
        "等待天数",
        "下次跟进日期",
        "截止日期",
        "关闭结果",
      ]
    : [
        "KEY-N",
        "Parent",
        "Project",
        "Title",
        "Status",
        "Type",
        "Discipline",
        "Priority",
        "Assignee",
        "Confirmer",
        "Latest Progress",
        "New Follow-Up",
        "Next Action",
        "Waiting On",
        "Waiting Days",
        "Next Follow-Up Date",
        "Due Date",
        "Closure Result",
      ];
  const baseWidths = [12, 14, 20, 40, 14, 14, 16, 12, 16, 16, 36, 32, 32, 20, 14, 16, 14, 36];
  const cfHeaders = projectCustomFields.map((def) => `${def.name} [CF:${def.key}]`);
  const cfWidths = projectCustomFields.map((def) => (def.type === "text" ? 24 : 18));

  const headers = [...baseHeaders, ...cfHeaders];
  const widths = [...baseWidths, ...cfWidths];
  ws.columns = headers.map((header, i) => ({ header, key: `c${i}`, width: widths[i] }));
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2563EB" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];

  const today = isoDate();
  const todayMs = Date.parse(`${today}T00:00:00Z`);

  for (const t of tasks) {
    const closed = t.status.category === "done" || t.status.category === "cancelled";
    const waitingDays =
      !closed && t.waitingSince
        ? Math.max(0, Math.round((todayMs - Date.parse(`${t.waitingSince}T00:00:00Z`)) / 86_400_000))
        : "";
    const discLabel = resolveDisciplineLabel(t.discipline, meta.disciplines, locale);
    const cfCells = projectCustomFields.map((def) =>
      formatCustomFieldCellValue(def, (t.customFields as Record<string, unknown> | null)?.[def.key], memberById),
    );
    ws.addRow([
      escapeExcelCell(t.key),
      escapeExcelCell(t.parent?.key ?? ""),
      escapeExcelCell(t.project.name),
      escapeExcelCell(t.title),
      escapeExcelCell(t.status.name),
      escapeExcelCell(t.type?.name ?? ""),
      escapeExcelCell(discLabel),
      escapeExcelCell(t.priority?.name ?? ""),
      escapeExcelCell(t.assignee?.displayName ?? ""),
      escapeExcelCell(t.reviewer?.displayName ?? ""),
      escapeExcelCell(t.latestProgress?.summary ?? ""),
      "",
      escapeExcelCell(t.nextAction ?? ""),
      escapeExcelCell(t.waitingOn ?? ""),
      waitingDays,
      escapeExcelCell(closed ? "" : (t.nextFollowUpDate ?? "")),
      escapeExcelCell(t.dueDate ?? ""),
      escapeExcelCell(closureByTask.get(t.id) ?? ""),
      ...cfCells,
    ]);
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

type ImportColumn =
  | "key"
  | "parent"
  | "title"
  | "description"
  | "status"
  | "type"
  | "priority"
  | "discipline"
  | "assignee"
  | "reviewer"
  | "startDate"
  | "dueDate"
  | "nextFollowUpDate"
  | "nextAction"
  | "waitingOn"
  | "estimateHours"
  | "newFollowUp";

const IMPORT_HEADERS: Record<ImportColumn, { en: string; zh: string; aliases: string[] }> = {
  key: { en: "Key", zh: "KEY-N", aliases: ["key", "key-n", "task key", "任务编号", "编号", "任务key"] },
  parent: { en: "Parent", zh: "所属主任务", aliases: ["parent", "parent key", "parent task", "所属主任务", "父任务", "主任务"] },
  title: { en: "Title", zh: "标题", aliases: ["title", "标题", "任务标题", "名称"] },
  description: { en: "Description", zh: "描述", aliases: ["description", "desc", "描述", "任务描述"] },
  status: { en: "Status", zh: "状态", aliases: ["status", "状态"] },
  type: { en: "Type", zh: "类型", aliases: ["type", "类型"] },
  priority: { en: "Priority", zh: "优先级", aliases: ["priority", "优先级"] },
  discipline: { en: "Discipline", zh: "专业", aliases: ["discipline", "专业", "专业代码"] },
  assignee: { en: "Assignee", zh: "负责人", aliases: ["assignee", "owner", "负责人", "执行人"] },
  reviewer: { en: "Confirmer", zh: "确认人", aliases: ["confirmer", "reviewer", "确认人", "审核人"] },
  startDate: { en: "Start Date", zh: "开始日期", aliases: ["start date", "startdate", "开始日期"] },
  dueDate: { en: "Due Date", zh: "截止日期", aliases: ["due date", "duedate", "截止日期", "到期日期"] },
  nextFollowUpDate: {
    en: "Next Follow-Up Date",
    zh: "下次跟进日期",
    aliases: ["next follow-up date", "next follow up date", "follow-up date", "follow up date", "下次跟进日期", "跟进日期"],
  },
  nextAction: { en: "Next Action", zh: "下一步行动", aliases: ["next action", "nextaction", "下一步行动"] },
  waitingOn: { en: "Waiting On", zh: "等待对象", aliases: ["waiting on", "waitingon", "等待对象"] },
  estimateHours: { en: "Estimate Hours", zh: "预估工时", aliases: ["estimate hours", "estimate", "预估工时", "预估工时（小时）"] },
  newFollowUp: {
    en: "New Follow-Up",
    zh: "新增跟进",
    aliases: ["new follow-up", "new follow up", "follow-up", "follow up", "新增跟进", "跟进记录", "新进展"],
  },
};
const IMPORT_COLUMNS = Object.keys(IMPORT_HEADERS) as ImportColumn[];
const REQUIRED_CREATE_ONLY_COLUMNS: ImportColumn[] = ["title"];

export async function buildTaskImportTemplate(
  locale: string,
  projectRef?: string | number,
  actor?: Actor,
): Promise<Buffer> {
  const zh = locale.startsWith("zh");
  let customFields: CustomFieldDef[] = [];
  let meta = await getTaskMeta();

  if (projectRef !== undefined && String(projectRef).trim() !== "") {
    const ref = String(projectRef).trim();
    const [project] = await db
      .select({ id: schema.projects.id })
      .from(schema.projects)
      .where(typeof projectRef === "number" || /^\d+$/.test(ref) ? eq(schema.projects.id, Number(ref)) : eq(schema.projects.key, ref.toUpperCase()))
      .limit(1);
    if (!project) throw notFound("Project");
    if (actor) {
      customFields = await customFieldsForProject(actor, project.id);
    } else {
      customFields = await db
        .select({
          id: schema.customFieldDefs.id,
          projectId: schema.customFieldDefs.projectId,
          key: schema.customFieldDefs.key,
          name: schema.customFieldDefs.name,
          type: schema.customFieldDefs.type,
          options: schema.customFieldDefs.options,
          required: schema.customFieldDefs.required,
          sortOrder: schema.customFieldDefs.sortOrder,
        })
        .from(schema.customFieldDefs)
        .where(or(isNull(schema.customFieldDefs.projectId), eq(schema.customFieldDefs.projectId, project.id)))
        .orderBy(sql`${schema.customFieldDefs.projectId} nulls first`, asc(schema.customFieldDefs.sortOrder), asc(schema.customFieldDefs.id));
    }
    meta = await getTaskMetaForProject(project.id);
  }

  const openStatuses = meta.statuses.filter((s) => s.category !== "done" && s.category !== "cancelled");
  const defaultStatus = openStatuses[0]?.key ?? "todo";
  const defaultType = meta.types[0]?.key ?? "task";
  const defaultPriority = meta.priorities[Math.floor(meta.priorities.length / 2)]?.key ?? meta.priorities[0]?.key ?? "medium";
  const defaultDiscipline = meta.disciplines.find((d) => d.isActive)?.code ?? "";

  const wb = new ExcelJS.Workbook();
  wb.creator = "EngDeck";
  const ws = wb.addWorksheet(zh ? "任务导入" : "Tasks");

  const stdCols = IMPORT_COLUMNS.map((c) => ({
    header: (zh ? IMPORT_HEADERS[c].zh : IMPORT_HEADERS[c].en) + (REQUIRED_CREATE_ONLY_COLUMNS.includes(c) ? " *" : ""),
    key: c,
    width: c === "title" || c === "description" || c === "nextAction" || c === "newFollowUp" ? 32 : 18,
  }));
  const cfCols = customFields.map((def) => ({
    header: `${def.name} [CF:${def.key}]${def.required ? " *" : ""}`,
    key: `cf_${def.key}`,
    width: def.type === "text" ? 24 : 18,
  }));

  ws.columns = [...stdCols, ...cfCols];
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2563EB" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];

  const sampleRow: Record<string, string | number> = {
    key: "",
    title: zh ? "示例任务：核对现场采购清单" : "Sample task: verify procurement list",
    description: zh ? "可填写背景说明或验收要求" : "Optional background or acceptance criteria",
    status: defaultStatus,
    type: defaultType,
    priority: defaultPriority,
    discipline: defaultDiscipline,
    parent: "",
    assignee: "",
    reviewer: "",
    startDate: "",
    dueDate: "",
    nextFollowUpDate: "",
    nextAction: zh ? "联系供应商确认交期" : "Confirm delivery date with vendor",
    waitingOn: "",
    estimateHours: 4,
    newFollowUp: "",
  };
  for (const def of customFields) {
    sampleRow[`cf_${def.key}`] = "";
  }
  ws.addRow(sampleRow);

  ws.getColumn("startDate").numFmt = "@";
  ws.getColumn("dueDate").numFmt = "@";
  ws.getColumn("nextFollowUpDate").numFmt = "@";
  for (const def of customFields) {
    if (def.type === "date") ws.getColumn(`cf_${def.key}`).numFmt = "@";
  }

  const help = wb.addWorksheet(zh ? "说明" : "Instructions");
  help.getColumn(1).width = 100;
  const lines = zh
    ? [
        "任务导入与批量更新填写说明",
        "· KEY-N / Key 列：留空表示新建任务；填写本项目已有任务编号（如 ENG-12）表示更新该任务。",
        "· 新建任务时，带 * 的“标题”列为必填（单条最多 500 字符）；更新任务时，留空字段保持原值不变。",
        "· 状态、类型、优先级、专业支持填写系统标识（如 todo / task / medium / electrical）或名称。",
        "· 负责人和确认人可填写项目成员的用户名（username）或唯一显示名，留空则不指定/不修改。",
        "· 新增跟进列填写非空内容时，将为对应任务追加一条跟进记录并同步更新最新进展。",
        "· 带 [CF:<key>] 后缀的列为项目自定义字段，请保留表头中的 [CF:<key>] 标识以便精确匹配。",
        "· 日期列（开始日期、截止日期、下次跟进日期及日期型自定义字段）请使用 YYYY-MM-DD 格式。",
        "· 请保留第一行表头，示例行可直接修改或删除。单次最多导入 1000 行。",
      ]
    : [
        "How to fill in this import / upsert template",
        "· Key column: leave blank to create a new task, or enter an existing project KEY-N (e.g. ENG-12) to update it.",
        "· When creating, Title (*) is required (max 500 characters). When updating, blank cells keep existing values.",
        "· Status, Type, Priority, and Discipline match either key/code (e.g. todo / task / medium / electrical) or name.",
        "· Assignee and Confirmer match a project member's username (or unique display name).",
        "· New Follow-Up: any non-empty text appends a follow-up entry and refreshes Latest Progress.",
        "· Columns ending with [CF:<key>] map to project custom fields; keep the [CF:<key>] suffix in the header.",
        "· Date columns (Start Date, Due Date, Next Follow-Up Date, and date custom fields) must use YYYY-MM-DD format.",
        "· Keep the header row; overwrite or delete the example row. Up to 1000 rows per import.",
      ];
  lines.forEach((line, i) => {
    const row = help.addRow([line]);
    if (i === 0) row.font = { bold: true, size: 13 };
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export type TaskImportErrorCode =
  | "task_not_found"
  | "title_required"
  | "title_too_long"
  | "status_unknown"
  | "status_closed"
  | "type_unknown"
  | "priority_unknown"
  | "discipline_unknown"
  | "assignee_unknown"
  | "parent_unknown"
  | "parent_self"
  | "parent_depth_exceeded"
  | "reviewer_unknown"
  | "start_date_invalid"
  | "due_date_invalid"
  | "date_order_invalid"
  | "follow_up_date_invalid"
  | "estimate_invalid"
  | "custom_field_invalid"
  | "custom_field_required";

export type TaskImportAction = "create" | "update" | "unchanged" | "error";

export type TaskImportRowChange = {
  field: string;
  from: unknown;
  to: unknown;
};

export type TaskImportRow = {
  row: number;
  action: TaskImportAction;
  key: string | null;
  parent: string | null;
  title: string;
  status: string | null;
  type: string | null;
  priority: string | null;
  discipline: string | null;
  assignee: string | null;
  reviewer: string | null;
  dueDate: string | null;
  changes?: TaskImportRowChange[];
  followUpSummary?: string | null;
  error?: TaskImportErrorCode | null;
  errors: TaskImportErrorCode[];
};

const normHeader = (s: string) => s.replace(/\*/g, "").trim().toLowerCase();

function readDateCell(cell: ExcelJS.Cell): string {
  const val = cell.value;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (val && typeof val === "object" && "result" in val && val.result instanceof Date) {
    return val.result.toISOString().slice(0, 10);
  }
  return (cell.text ?? "").trim();
}

const DATE_COLUMNS = new Set<ImportColumn>(["startDate", "dueDate", "nextFollowUpDate"]);

async function readTaskRows(data: ArrayBuffer, customFields: CustomFieldDef[]) {
  if (data.byteLength > MAX_IMPORT_BYTES) {
    throw new ApiError("bad_request", "The file is larger than 10 MB", { code: "too_large" });
  }
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data);
  } catch {
    throw new ApiError("bad_request", "Could not read the file. Upload an .xlsx workbook.", { code: "invalid_file" });
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new ApiError("bad_request", "The workbook has no sheets", { code: "invalid_file" });

  const cfByKey = new Map(customFields.map((d) => [d.key.toLowerCase(), d]));
  const cfByName = new Map<string, CustomFieldDef>();
  for (const d of customFields) {
    const low = d.name.trim().toLowerCase();
    if (!cfByName.has(low)) cfByName.set(low, d);
  }

  const colIndex = new Map<ImportColumn, number>();
  const cfColIndex = new Map<string, number>();

  ws.getRow(1).eachCell((cell, col) => {
    const rawText = cell.text ?? "";
    const text = normHeader(rawText);
    const cfKey = parseCustomFieldHeader(rawText);
    if (cfKey && cfByKey.has(cfKey)) {
      const def = cfByKey.get(cfKey)!;
      if (!cfColIndex.has(def.key)) cfColIndex.set(def.key, col);
      return;
    }
    const match = IMPORT_COLUMNS.find((c) => IMPORT_HEADERS[c].aliases.includes(text));
    if (match && !colIndex.has(match)) {
      colIndex.set(match, col);
      return;
    }
    const byName = cfByName.get(text);
    if (byName && !cfColIndex.has(byName.key)) {
      cfColIndex.set(byName.key, col);
    }
  });

  if (!colIndex.has("key") && !colIndex.has("title")) {
    throw new ApiError("bad_request", "Missing columns: title", { code: "missing_columns", columns: ["title"] });
  }

  const rows: { row: number; values: Record<ImportColumn, string>; customValues: Record<string, string> }[] = [];
  ws.eachRow({ includeEmpty: false }, (r, n) => {
    if (n === 1) return;
    const values = Object.fromEntries(
      IMPORT_COLUMNS.map((c) => {
        if (!colIndex.has(c)) return [c, ""];
        const cell = r.getCell(colIndex.get(c)!);
        return [c, DATE_COLUMNS.has(c) ? readDateCell(cell) : (cell.text ?? "").trim()];
      }),
    ) as Record<ImportColumn, string>;
    const customValues: Record<string, string> = {};
    for (const [cfKey, col] of cfColIndex) {
      const def = cfByKey.get(cfKey.toLowerCase());
      const cell = r.getCell(col);
      customValues[cfKey] = def?.type === "date" ? readDateCell(cell) : (cell.text ?? "").trim();
    }
    if (Object.values(values).every((v) => !v) && Object.values(customValues).every((v) => !v)) return;
    rows.push({ row: n, values, customValues });
  });

  if (rows.length > MAX_IMPORT_ROWS) {
    throw new ApiError("bad_request", `At most ${MAX_IMPORT_ROWS} rows per import`, { code: "too_many_rows" });
  }
  return { rows, presentCustomFieldKeys: new Set(cfColIndex.keys()) };
}

export type ExistingTaskSnapshot = {
  id: number;
  number: number;
  parentId: number | null;
  title: string;
  description: string | null;
  statusId: number;
  typeId: number | null;
  priorityId: number | null;
  discipline: string | null;
  assigneeId: number | null;
  reviewerId: number | null;
  startDate: string | null;
  dueDate: string | null;
  nextFollowUpDate: string | null;
  nextAction: string | null;
  waitingOn: string | null;
  estimateHours: string | null;
  customFields: Record<string, unknown> | null;
};

export type TaskUpsertLookup = {
  projectKey: string;
  statuses: Array<{ id: number; key: string; name: string; category: string }>;
  types: Array<{ id: number; key: string; name: string }>;
  priorities: Array<{ id: number; key: string; name: string }>;
  disciplines: Array<{ code: string; name: string; nameEn: string | null; isActive: boolean }>;
  members: MemberIdentity[];
  existingTasks: ExistingTaskSnapshot[];
  customFields: CustomFieldDef[];
  presentCustomFieldKeys?: Set<string>;
};

export type TaskImportParsedRow = TaskImportRow & {
  existingTaskId: number | null;
  parentId: number | null;
  description: string | null;
  statusId: number;
  typeId: number | null;
  priorityId: number | null;
  assigneeId: number | null;
  reviewerId: number | null;
  startDate: string | null;
  nextFollowUpDate: string | null;
  nextAction: string | null;
  waitingOn: string | null;
  estimateHours: string | null;
  customFields: Record<string, unknown>;
  taskPatch: z.infer<typeof updateTaskInput>;
  customFieldPatch: Record<string, unknown>;
  followUpDetail: string | null;
};

/** Pure helper that validates and diffs a single parsed Excel row against existing project state. */
export function evaluateTaskImportRow(
  rowNum: number,
  v: Record<ImportColumn, string>,
  customValues: Record<string, string>,
  lookup: TaskUpsertLookup,
): TaskImportParsedRow {
  const statusLookup = new Map<string, (typeof lookup.statuses)[number]>();
  const statusById = new Map<number, (typeof lookup.statuses)[number]>();
  for (const s of lookup.statuses) {
    statusById.set(s.id, s);
    for (const k of [s.key.toLowerCase(), s.name.trim().toLowerCase()]) {
      if (!statusLookup.has(k)) statusLookup.set(k, s);
    }
  }
  const defaultStatus =
    lookup.statuses.find((s) => s.category === "todo") ??
    lookup.statuses.find((s) => s.category !== "done" && s.category !== "cancelled") ??
    lookup.statuses[0];

  const typeLookup = new Map<string, (typeof lookup.types)[number]>();
  const typeById = new Map<number, (typeof lookup.types)[number]>();
  for (const ty of lookup.types) {
    typeById.set(ty.id, ty);
    for (const k of [ty.key.toLowerCase(), ty.name.trim().toLowerCase()]) {
      if (!typeLookup.has(k)) typeLookup.set(k, ty);
    }
  }

  const priorityLookup = new Map<string, (typeof lookup.priorities)[number]>();
  const priorityById = new Map<number, (typeof lookup.priorities)[number]>();
  for (const p of lookup.priorities) {
    priorityById.set(p.id, p);
    for (const k of [p.key.toLowerCase(), p.name.trim().toLowerCase()]) {
      if (!priorityLookup.has(k)) priorityLookup.set(k, p);
    }
  }

  const discLookup = new Map<string, (typeof lookup.disciplines)[number]>();
  for (const d of lookup.disciplines) {
    for (const k of [d.code.toLowerCase(), d.name.trim().toLowerCase(), d.nameEn?.trim().toLowerCase()]) {
      if (k && !discLookup.has(k)) discLookup.set(k, d);
    }
  }

  const memberByUsername = new Map(lookup.members.map((m) => [m.username.trim().toLowerCase(), m]));
  const memberByDisplayName = new Map<string, MemberIdentity[]>();
  const memberById = new Map<number, MemberIdentity>();
  for (const m of lookup.members) {
    memberById.set(m.id, m);
    const dk = m.displayName.trim().toLowerCase();
    const arr = memberByDisplayName.get(dk) ?? [];
    arr.push(m);
    memberByDisplayName.set(dk, arr);
  }

  const existingById = new Map(lookup.existingTasks.map((t) => [t.id, t]));
  const existingByKey = new Map(
    lookup.existingTasks.map((t) => [`${lookup.projectKey.toUpperCase()}-${t.number}`, t]),
  );
  const taskDepth = (taskId: number): number => {
    let depth = 0;
    let cur: number | null = taskId;
    const seen = new Set<number>();
    while (cur != null && !seen.has(cur)) {
      seen.add(cur);
      depth++;
      cur = existingById.get(cur)?.parentId ?? null;
    }
    return depth;
  };

  const errors: TaskImportErrorCode[] = [];
  const rawKey = v.key?.trim() || "";
  const isUpsert = rawKey.length > 0;
  const followUpText = v.newFollowUp?.trim() || "";
  const followUpSummary = followUpText
    ? followUpText.length > 500
      ? `${followUpText.slice(0, 497)}...`
      : followUpText
    : null;
  const followUpDetail = followUpText ? followUpText.slice(0, 20_000) : null;

  if (isUpsert) {
    const normKey = rawKey.toUpperCase();
    const existing = existingByKey.get(normKey);
    if (!existing) {
      return {
        row: rowNum,
        action: "error",
        key: normKey,
        existingTaskId: null,
        parent: v.parent || null,
        parentId: null,
        title: v.title ? v.title.slice(0, 500) : normKey,
        description: null,
        status: v.status || null,
        type: v.type || null,
        priority: v.priority || null,
        discipline: v.discipline || null,
        assignee: v.assignee || null,
        reviewer: v.reviewer || null,
        statusId: defaultStatus?.id ?? 0,
        typeId: null,
        priorityId: null,
        assigneeId: null,
        reviewerId: null,
        startDate: null,
        dueDate: v.dueDate || null,
        nextFollowUpDate: null,
        nextAction: null,
        waitingOn: null,
        estimateHours: null,
        customFields: {},
        taskPatch: {},
        customFieldPatch: {},
        changes: [],
        followUpSummary,
        followUpDetail,
        error: "task_not_found",
        errors: ["task_not_found"],
      };
    }

    const changes: TaskImportRowChange[] = [];
    const taskPatch: z.infer<typeof updateTaskInput> = {};
    const customFieldPatch: Record<string, unknown> = {};

    if (v.title) {
      if (v.title.length > 500) errors.push("title_too_long");
      else if (v.title !== existing.title) {
        changes.push({ field: "title", from: existing.title, to: v.title });
        taskPatch.title = v.title;
      }
    }

    if (v.description) {
      const nextDesc = v.description.slice(0, 100_000);
      if (nextDesc !== (existing.description ?? "")) {
        changes.push({ field: "description", from: existing.description, to: nextDesc });
        taskPatch.description = nextDesc;
      }
    }

    const statusMatch = v.status ? statusLookup.get(v.status.toLowerCase()) : null;
    if (v.status) {
      if (!statusMatch) errors.push("status_unknown");
      else if ((statusMatch.category === "done" || statusMatch.category === "cancelled") && statusMatch.id !== existing.statusId) {
        errors.push("status_closed");
      } else if (statusMatch.id !== existing.statusId) {
        changes.push({
          field: "status",
          from: statusById.get(existing.statusId)?.name ?? existing.statusId,
          to: statusMatch.name,
        });
        taskPatch.statusId = statusMatch.id;
      }
    }

    const typeMatch = v.type ? typeLookup.get(v.type.toLowerCase()) : null;
    if (v.type) {
      if (!typeMatch) errors.push("type_unknown");
      else if (typeMatch.id !== existing.typeId) {
        changes.push({
          field: "type",
          from: existing.typeId ? (typeById.get(existing.typeId)?.name ?? existing.typeId) : null,
          to: typeMatch.name,
        });
        taskPatch.typeId = typeMatch.id;
      }
    }

    const priorityMatch = v.priority ? priorityLookup.get(v.priority.toLowerCase()) : null;
    if (v.priority) {
      if (!priorityMatch) errors.push("priority_unknown");
      else if (priorityMatch.id !== existing.priorityId) {
        changes.push({
          field: "priority",
          from: existing.priorityId ? (priorityById.get(existing.priorityId)?.name ?? existing.priorityId) : null,
          to: priorityMatch.name,
        });
        taskPatch.priorityId = priorityMatch.id;
      }
    }

    const discMatch = v.discipline ? discLookup.get(v.discipline.toLowerCase()) : null;
    if (v.discipline) {
      if (!discMatch || (!discMatch.isActive && discMatch.code !== existing.discipline)) {
        errors.push("discipline_unknown");
      } else if (discMatch.code !== existing.discipline) {
        changes.push({ field: "discipline", from: existing.discipline, to: discMatch.code });
        taskPatch.discipline = discMatch.code;
      }
    }

    const assigneeMatch = v.assignee
      ? resolveMemberMatch(v.assignee, memberByUsername, memberByDisplayName, existing.assigneeId)
      : null;
    if (v.assignee) {
      if (!assigneeMatch) errors.push("assignee_unknown");
      else if (assigneeMatch.id !== existing.assigneeId) {
        changes.push({
          field: "assignee",
          from: existing.assigneeId ? (memberById.get(existing.assigneeId)?.displayName ?? existing.assigneeId) : null,
          to: assigneeMatch.displayName,
        });
        taskPatch.assigneeId = assigneeMatch.id;
      }
    }

    const reviewerMatch = v.reviewer
      ? resolveMemberMatch(v.reviewer, memberByUsername, memberByDisplayName, existing.reviewerId)
      : null;
    if (v.reviewer) {
      if (!reviewerMatch) errors.push("reviewer_unknown");
      else if (reviewerMatch.id !== existing.reviewerId) {
        changes.push({
          field: "reviewer",
          from: existing.reviewerId ? (memberById.get(existing.reviewerId)?.displayName ?? existing.reviewerId) : null,
          to: reviewerMatch.displayName,
        });
        taskPatch.reviewerId = reviewerMatch.id;
      }
    }

    const startOk = !v.startDate || validateImportDate(v.startDate);
    if (!startOk) errors.push("start_date_invalid");
    const dueOk = !v.dueDate || validateImportDate(v.dueDate);
    if (!dueOk) errors.push("due_date_invalid");
    const effectiveStart = v.startDate && startOk ? v.startDate : existing.startDate;
    const effectiveDue = v.dueDate && dueOk ? v.dueDate : existing.dueDate;
    if (effectiveStart && effectiveDue && startOk && dueOk && effectiveStart > effectiveDue) {
      errors.push("date_order_invalid");
    }
    if (v.startDate && startOk && v.startDate !== existing.startDate) {
      changes.push({ field: "startDate", from: existing.startDate, to: v.startDate });
      taskPatch.startDate = v.startDate;
    }
    if (v.dueDate && dueOk && v.dueDate !== existing.dueDate) {
      changes.push({ field: "dueDate", from: existing.dueDate, to: v.dueDate });
      taskPatch.dueDate = v.dueDate;
    }

    if (v.nextFollowUpDate) {
      if (!validateImportDate(v.nextFollowUpDate)) errors.push("follow_up_date_invalid");
      else if (v.nextFollowUpDate !== existing.nextFollowUpDate) {
        changes.push({ field: "nextFollowUpDate", from: existing.nextFollowUpDate, to: v.nextFollowUpDate });
        taskPatch.nextFollowUpDate = v.nextFollowUpDate;
      }
    }

    if (v.nextAction) {
      const nextAction = v.nextAction.slice(0, 500);
      if (nextAction !== (existing.nextAction ?? "")) {
        changes.push({ field: "nextAction", from: existing.nextAction, to: nextAction });
        taskPatch.nextAction = nextAction;
      }
    }

    if (v.waitingOn) {
      const waitingOn = v.waitingOn.slice(0, 200);
      if (waitingOn !== (existing.waitingOn ?? "")) {
        changes.push({ field: "waitingOn", from: existing.waitingOn, to: waitingOn });
        taskPatch.waitingOn = waitingOn;
      }
    }

    if (v.estimateHours) {
      const n = Number(v.estimateHours);
      if (!Number.isFinite(n) || n < 0 || n > 100_000) errors.push("estimate_invalid");
      else {
        const prevNum = existing.estimateHours == null ? null : Number(existing.estimateHours);
        if (prevNum !== n) {
          changes.push({ field: "estimateHours", from: prevNum, to: n });
          taskPatch.estimateHours = n;
        }
      }
    }

    if (v.parent) {
      const pKey = v.parent.trim().toUpperCase();
      const foundParent = existingByKey.get(pKey);
      if (!foundParent) errors.push("parent_unknown");
      else if (foundParent.id === existing.id) errors.push("parent_self");
      else if (taskDepth(foundParent.id) >= MAX_TASK_DEPTH) errors.push("parent_depth_exceeded");
      else if (foundParent.id !== existing.parentId) {
        const prevParent = existing.parentId ? existingById.get(existing.parentId) : null;
        changes.push({
          field: "parent",
          from: prevParent ? `${lookup.projectKey}-${prevParent.number}` : null,
          to: pKey,
        });
        taskPatch.parentId = foundParent.id;
      }
    }

    const existingCf = existing.customFields ?? {};
    for (const def of lookup.customFields) {
      const rawCell = customValues[def.key];
      if (!rawCell) continue;
      const coerced = coerceCustomFieldCellValue(def, rawCell, {
        memberByUsername,
        memberByDisplayName,
        preferredUserId: typeof existingCf[def.key] === "number" ? (existingCf[def.key] as number) : null,
      });
      if (!coerced.ok) {
        if (!errors.includes("custom_field_invalid")) errors.push("custom_field_invalid");
        continue;
      }
      const prevVal = existingCf[def.key] ?? null;
      if (JSON.stringify(prevVal) !== JSON.stringify(coerced.value)) {
        changes.push({ field: `${def.name} [CF:${def.key}]`, from: prevVal, to: coerced.value });
        customFieldPatch[def.key] = coerced.value;
      }
    }

    const action: TaskImportAction = errors.length > 0 ? "error" : changes.length > 0 || !!followUpSummary ? "update" : "unchanged";
    const resolvedTitle = taskPatch.title ?? existing.title;
    const resolvedStatus = statusMatch?.name ?? (statusById.get(existing.statusId)?.name || null);
    const resolvedType = typeMatch?.name ?? (existing.typeId ? (typeById.get(existing.typeId)?.name ?? null) : null);
    const resolvedPriority = priorityMatch?.name ?? (existing.priorityId ? (priorityById.get(existing.priorityId)?.name ?? null) : null);
    const resolvedDisc = discMatch?.code ?? existing.discipline;
    const resolvedAssignee = assigneeMatch?.displayName ?? (existing.assigneeId ? (memberById.get(existing.assigneeId)?.displayName ?? null) : null);
    const resolvedReviewer = reviewerMatch?.displayName ?? (existing.reviewerId ? (memberById.get(existing.reviewerId)?.displayName ?? null) : null);

    return {
      row: rowNum,
      action,
      key: normKey,
      existingTaskId: existing.id,
      parent: v.parent ? v.parent.trim().toUpperCase() : null,
      parentId: taskPatch.parentId ?? existing.parentId,
      title: resolvedTitle,
      description: taskPatch.description ?? existing.description,
      status: resolvedStatus,
      type: resolvedType,
      priority: resolvedPriority,
      discipline: resolvedDisc,
      assignee: resolvedAssignee,
      reviewer: resolvedReviewer,
      statusId: statusMatch?.id ?? existing.statusId,
      typeId: typeMatch?.id ?? existing.typeId,
      priorityId: priorityMatch?.id ?? existing.priorityId,
      assigneeId: assigneeMatch?.id ?? existing.assigneeId,
      reviewerId: reviewerMatch?.id ?? existing.reviewerId,
      startDate: taskPatch.startDate ?? existing.startDate,
      dueDate: taskPatch.dueDate ?? existing.dueDate,
      nextFollowUpDate: taskPatch.nextFollowUpDate ?? existing.nextFollowUpDate,
      nextAction: taskPatch.nextAction ?? existing.nextAction,
      waitingOn: taskPatch.waitingOn ?? existing.waitingOn,
      estimateHours: taskPatch.estimateHours != null ? String(taskPatch.estimateHours) : existing.estimateHours,
      customFields: { ...existingCf, ...customFieldPatch },
      taskPatch,
      customFieldPatch,
      changes,
      followUpSummary,
      followUpDetail,
      error: errors[0] ?? null,
      errors,
    };
  }

  // Create mode (blank Key)
  if (!v.title) errors.push("title_required");
  else if (v.title.length > 500) errors.push("title_too_long");

  const statusMatch = v.status ? statusLookup.get(v.status.toLowerCase()) : defaultStatus;
  if (v.status && !statusMatch) errors.push("status_unknown");
  else if (statusMatch && (statusMatch.category === "done" || statusMatch.category === "cancelled")) {
    errors.push("status_closed");
  }

  const typeMatch = v.type ? typeLookup.get(v.type.toLowerCase()) : null;
  if (v.type && !typeMatch) errors.push("type_unknown");

  const priorityMatch = v.priority ? priorityLookup.get(v.priority.toLowerCase()) : null;
  if (v.priority && !priorityMatch) errors.push("priority_unknown");

  const discMatch = v.discipline ? discLookup.get(v.discipline.toLowerCase()) : null;
  if (v.discipline && (!discMatch || !discMatch.isActive)) errors.push("discipline_unknown");

  const assigneeMatch = v.assignee ? resolveMemberMatch(v.assignee, memberByUsername, memberByDisplayName) : null;
  if (v.assignee && !assigneeMatch) errors.push("assignee_unknown");

  const reviewerMatch = v.reviewer ? resolveMemberMatch(v.reviewer, memberByUsername, memberByDisplayName) : null;
  if (v.reviewer && !reviewerMatch) errors.push("reviewer_unknown");

  const startOk = !v.startDate || validateImportDate(v.startDate);
  if (!startOk) errors.push("start_date_invalid");
  const dueOk = !v.dueDate || validateImportDate(v.dueDate);
  if (!dueOk) errors.push("due_date_invalid");
  if (v.startDate && v.dueDate && startOk && dueOk && v.startDate > v.dueDate) {
    errors.push("date_order_invalid");
  }
  if (v.nextFollowUpDate && !validateImportDate(v.nextFollowUpDate)) {
    errors.push("follow_up_date_invalid");
  }

  let estimateHours: string | null = null;
  if (v.estimateHours) {
    const n = Number(v.estimateHours);
    if (!Number.isFinite(n) || n < 0 || n > 100_000) errors.push("estimate_invalid");
    else estimateHours = String(n);
  }

  let parentMatch: { id: number; key: string } | null = null;
  if (v.parent) {
    const key = v.parent.trim().toUpperCase();
    const found = existingByKey.get(key);
    if (!found) errors.push("parent_unknown");
    else if (taskDepth(found.id) >= MAX_TASK_DEPTH) errors.push("parent_depth_exceeded");
    else parentMatch = { id: found.id, key };
  }

  const customFields: Record<string, unknown> = {};
  for (const def of lookup.customFields) {
    const rawCell = customValues[def.key] ?? "";
    if (!rawCell) {
      if (def.required && lookup.presentCustomFieldKeys?.has(def.key)) {
        if (!errors.includes("custom_field_required")) errors.push("custom_field_required");
      }
      continue;
    }
    const coerced = coerceCustomFieldCellValue(def, rawCell, { memberByUsername, memberByDisplayName });
    if (!coerced.ok) {
      if (!errors.includes("custom_field_invalid")) errors.push("custom_field_invalid");
      continue;
    }
    if (coerced.value != null) customFields[def.key] = coerced.value;
  }

  return {
    row: rowNum,
    action: errors.length > 0 ? "error" : "create",
    key: null,
    existingTaskId: null,
    parent: parentMatch?.key ?? (v.parent || null),
    parentId: parentMatch?.id ?? null,
    title: v.title.slice(0, 500),
    description: v.description ? v.description.slice(0, 100_000) : null,
    status: statusMatch?.name ?? (v.status || null),
    type: typeMatch?.name ?? (v.type || null),
    priority: priorityMatch?.name ?? (v.priority || null),
    discipline: discMatch?.code ?? (v.discipline || null),
    assignee: assigneeMatch?.displayName ?? (v.assignee || null),
    reviewer: reviewerMatch?.displayName ?? (v.reviewer || null),
    statusId: statusMatch?.id ?? defaultStatus?.id ?? 0,
    typeId: typeMatch?.id ?? null,
    priorityId: priorityMatch?.id ?? null,
    assigneeId: assigneeMatch?.id ?? null,
    reviewerId: reviewerMatch?.id ?? null,
    startDate: v.startDate || null,
    dueDate: v.dueDate || null,
    nextFollowUpDate: v.nextFollowUpDate || null,
    nextAction: v.nextAction ? v.nextAction.slice(0, 500) : null,
    waitingOn: v.waitingOn ? v.waitingOn.slice(0, 200) : null,
    estimateHours,
    customFields,
    taskPatch: {},
    customFieldPatch: {},
    changes: [],
    followUpSummary,
    followUpDetail,
    error: errors[0] ?? null,
    errors,
  };
}

export async function importTasksWorkbook(
  actor: Actor,
  projectRef: string | number,
  buffer: ArrayBuffer,
  opts: { dryRun: boolean },
) {
  const projectWhere =
    typeof projectRef === "number" || /^\d+$/.test(projectRef)
      ? eq(schema.projects.id, Number(projectRef))
      : eq(schema.projects.key, String(projectRef).trim().toUpperCase());
  const [project] = await db.select().from(schema.projects).where(projectWhere);
  if (!project) throw notFound("Project");
  await assertCanEditContent(actor, project.id);

  const customFields = await customFieldsForProject(actor, project.id);
  const { rows: rawRows, presentCustomFieldKeys } = await readTaskRows(buffer, customFields);

  const [statuses, types, priorities, disciplines, members, existingTasks] = await Promise.all([
    db
      .select()
      .from(schema.taskStatuses)
      .where(or(isNull(schema.taskStatuses.projectId), eq(schema.taskStatuses.projectId, project.id)))
      .orderBy(sql`${schema.taskStatuses.projectId} is null asc`, asc(schema.taskStatuses.sortOrder)),
    db
      .select()
      .from(schema.taskTypes)
      .where(or(isNull(schema.taskTypes.projectId), eq(schema.taskTypes.projectId, project.id)))
      .orderBy(sql`${schema.taskTypes.projectId} is null asc`, asc(schema.taskTypes.sortOrder)),
    db.select().from(schema.taskPriorities).orderBy(desc(schema.taskPriorities.level)),
    db.select().from(schema.disciplines).orderBy(asc(schema.disciplines.sortOrder), asc(schema.disciplines.id)),
    db
      .select({ id: schema.users.id, username: schema.users.username, displayName: schema.users.displayName })
      .from(schema.projectMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.projectMembers.userId))
      .where(and(eq(schema.projectMembers.projectId, project.id), eq(schema.users.isActive, true))),
    db
      .select({
        id: schema.tasks.id,
        number: schema.tasks.number,
        parentId: schema.tasks.parentId,
        title: schema.tasks.title,
        description: schema.tasks.description,
        statusId: schema.tasks.statusId,
        typeId: schema.tasks.typeId,
        priorityId: schema.tasks.priorityId,
        discipline: schema.tasks.discipline,
        assigneeId: schema.tasks.assigneeId,
        reviewerId: schema.tasks.reviewerId,
        startDate: schema.tasks.startDate,
        dueDate: schema.tasks.dueDate,
        nextFollowUpDate: schema.tasks.nextFollowUpDate,
        nextAction: schema.tasks.nextAction,
        waitingOn: schema.tasks.waitingOn,
        estimateHours: schema.tasks.estimateHours,
        customFields: schema.tasks.customFields,
      })
      .from(schema.tasks)
      .where(and(eq(schema.tasks.projectId, project.id), isNull(schema.tasks.deletedAt))),
  ]);

  if (!statuses.some((s) => s.category !== "done" && s.category !== "cancelled")) {
    throw new ApiError("internal", "No default status configured");
  }

  const lookup: TaskUpsertLookup = {
    projectKey: project.key,
    statuses,
    types,
    priorities,
    disciplines,
    members,
    existingTasks,
    customFields,
    presentCustomFieldKeys,
  };

  const rows: TaskImportParsedRow[] = rawRows.map(({ row, values, customValues }) =>
    evaluateTaskImportRow(row, values, customValues, lookup),
  );

  const createRows = rows.filter((r) => r.action === "create");
  const updateRows = rows.filter((r) => r.action === "update");
  const unchangedRows = rows.filter((r) => r.action === "unchanged");
  const errorRows = rows.filter((r) => r.action === "error");
  const validRows = rows.filter((r) => r.action !== "error");

  let created = createRows.length;
  let updated = updateRows.length;
  let followUpsAdded = validRows.filter((r) => !!r.followUpSummary).length;

  if (!opts.dryRun) {
    created = 0;
    updated = 0;
    followUpsAdded = 0;

    if (createRows.length) {
      const insertedTasks = await db.transaction(async (tx) => {
        const [{ seq }] = await tx
          .update(schema.projects)
          .set({ taskSeq: sql`${schema.projects.taskSeq} + ${createRows.length}` })
          .where(eq(schema.projects.id, project.id))
          .returning({ seq: schema.projects.taskSeq });
        const startNumber = seq - createRows.length + 1;

        const inserted = await tx
          .insert(schema.tasks)
          .values(
            createRows.map((r, i) => ({
              projectId: project.id,
              parentId: r.parentId,
              number: startNumber + i,
              sortOrder: startNumber + i,
              title: r.title,
              description: r.description,
              statusId: r.statusId,
              typeId: r.typeId,
              priorityId: r.priorityId,
              discipline: r.discipline,
              assigneeId: r.assigneeId,
              reviewerId: r.reviewerId,
              creatorId: actor.user.id,
              startDate: r.startDate,
              dueDate: r.dueDate,
              nextFollowUpDate: r.nextFollowUpDate,
              nextAction: r.nextAction,
              waitingOn: r.waitingOn,
              estimateHours: r.estimateHours,
              customFields: r.customFields,
            })),
          )
          .returning({
            id: schema.tasks.id,
            number: schema.tasks.number,
            title: schema.tasks.title,
            assigneeId: schema.tasks.assigneeId,
            reviewerId: schema.tasks.reviewerId,
          });

        if (inserted.length) {
          await tx.insert(schema.changeLogs).values(
            inserted.map((t) => ({
              entityType: "task" as const,
              entityId: t.id,
              projectId: project.id,
              action: "created",
              changes: [],
              meta: { imported: true },
              actorId: actor.user.id,
              viaAgent: actor.viaApiKey,
            })),
          );
          await enqueueWebhookEvent(tx, {
            entityType: "task",
            entityId: inserted[0].id,
            projectId: project.id,
            action: "imported",
            changes: [],
            meta: {
              count: inserted.length,
              projectKey: project.key,
              taskIds: inserted.map((t) => t.id),
            },
            actor: { id: actor.user.id, username: actor.user.username, displayName: actor.user.displayName },
            viaAgent: actor.viaApiKey,
          });

          const assignedByUser = new Map<number, typeof inserted>();
          const reviewByUser = new Map<number, typeof inserted>();
          for (const t of inserted) {
            if (t.assigneeId && t.assigneeId !== actor.user.id) {
              const list = assignedByUser.get(t.assigneeId) ?? [];
              list.push(t);
              assignedByUser.set(t.assigneeId, list);
            }
            if (t.reviewerId && t.reviewerId !== actor.user.id) {
              const list = reviewByUser.get(t.reviewerId) ?? [];
              list.push(t);
              reviewByUser.set(t.reviewerId, list);
            }
          }
          for (const [uid, list] of assignedByUser) {
            const first = list[0];
            await notify(tx, actor, {
              userIds: [uid],
              type: "task_assigned",
              entityType: "task",
              entityId: first.id,
              data: {
                taskKey: `${project.key}-${first.number}`,
                title: list.length === 1 ? first.title : `${first.title} (+${list.length - 1})`,
                importCount: list.length,
              },
            });
          }
          for (const [uid, list] of reviewByUser) {
            const first = list[0];
            await notify(tx, actor, {
              userIds: [uid],
              type: "task_review",
              entityType: "task",
              entityId: first.id,
              data: {
                taskKey: `${project.key}-${first.number}`,
                title: list.length === 1 ? first.title : `${first.title} (+${list.length - 1})`,
                importCount: list.length,
              },
            });
          }
        }
        return inserted;
      });
      created = insertedTasks.length;

      for (let i = 0; i < createRows.length; i++) {
        const row = createRows[i];
        const createdTask = insertedTasks[i];
        if (createdTask) {
          row.key = `${project.key}-${createdTask.number}`;
          if (row.followUpSummary && row.followUpDetail) {
            await addTaskFollowUp(actor, createdTask.id, {
              summary: row.followUpSummary,
              detail: row.followUpDetail,
            });
            followUpsAdded++;
          }
        }
      }
    }

    for (const r of updateRows) {
      if (!r.key) continue;
      if (Object.keys(r.taskPatch).length > 0) {
        await updateTask(actor, r.key, r.taskPatch);
      }
      if (Object.keys(r.customFieldPatch).length > 0) {
        await setTaskCustomFields(actor, r.key, r.customFieldPatch);
      }
      if (r.followUpSummary && r.followUpDetail) {
        await addTaskFollowUp(actor, r.key, {
          summary: r.followUpSummary,
          detail: r.followUpDetail,
        });
        followUpsAdded++;
      }
      updated++;
    }
  }

  const summary = {
    created,
    updated,
    unchanged: unchangedRows.length,
    followUpsAdded,
    errors: errorRows.length,
  };

  return {
    dryRun: opts.dryRun,
    projectKey: project.key,
    total: rows.length,
    valid: validRows.length,
    invalid: errorRows.length,
    created,
    updated,
    unchanged: unchangedRows.length,
    followUpsAdded,
    errors: errorRows.length,
    summary,
    rows: rows.map(
      ({
        existingTaskId: _eid,
        parentId: _pid,
        description: _desc,
        statusId: _s,
        typeId: _t,
        priorityId: _p,
        assigneeId: _a,
        reviewerId: _r,
        startDate: _sd,
        nextFollowUpDate: _nf,
        nextAction: _na,
        waitingOn: _wo,
        estimateHours: _eh,
        customFields: _cf,
        taskPatch: _tp,
        customFieldPatch: _cfp,
        followUpDetail: _fd,
        ...preview
      }) => {
        void _eid;
        void _pid;
        void _desc;
        void _s;
        void _t;
        void _p;
        void _a;
        void _r;
        void _sd;
        void _nf;
        void _na;
        void _wo;
        void _eh;
        void _cf;
        void _tp;
        void _cfp;
        void _fd;
        return preview;
      },
    ),
  };
}

export type TaskImportSummary = TaskImportResult["summary"];
export type TaskImportResult = Awaited<ReturnType<typeof importTasksWorkbook>>;
