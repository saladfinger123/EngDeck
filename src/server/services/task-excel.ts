import "server-only";
import ExcelJS from "exceljs";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { ApiError, notFound } from "../errors";
import { escapeExcelCell, MAX_TASK_DEPTH, validateImportDate } from "../task-excel-utils";
import { enqueueWebhookEvent } from "../webhooks/dispatch";
import { isoDate } from "./common";
import { getTaskMeta } from "./meta";
import { notify } from "./notifications";
import { assertCanEditContent } from "./projects";
import { listTasks, type ListTasksQuery } from "./tasks";

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const MAX_IMPORT_ROWS = 1000;
const EXPORT_LIMIT = 5000;

export async function exportTasksWorkbook(actor: Actor, query: ListTasksQuery, locale = "en"): Promise<Buffer> {
  const zh = locale.startsWith("zh");
  const { items: tasks } = await listTasks(
    actor,
    { ...query, page: 1, pageSize: EXPORT_LIMIT },
    { maxLimit: EXPORT_LIMIT, includeSubtaskStats: false },
  );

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
  const headers = zh
    ? [
        "KEY-N",
        "所属主任务",
        "项目",
        "标题",
        "状态",
        "类型",
        "优先级",
        "负责人",
        "确认人",
        "最新进展",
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
        "Priority",
        "Assignee",
        "Confirmer",
        "Latest Progress",
        "Next Action",
        "Waiting On",
        "Waiting Days",
        "Next Follow-Up Date",
        "Due Date",
        "Closure Result",
      ];
  const widths = [12, 14, 20, 40, 14, 14, 12, 16, 16, 36, 32, 20, 14, 16, 14, 36];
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
    ws.addRow([
      escapeExcelCell(t.key),
      escapeExcelCell(t.parent?.key ?? ""),
      escapeExcelCell(t.project.name),
      escapeExcelCell(t.title),
      escapeExcelCell(t.status.name),
      escapeExcelCell(t.type?.name ?? ""),
      escapeExcelCell(t.priority?.name ?? ""),
      escapeExcelCell(t.assignee?.displayName ?? ""),
      escapeExcelCell(t.reviewer?.displayName ?? ""),
      escapeExcelCell(t.latestProgress?.summary ?? ""),
      escapeExcelCell(t.nextAction ?? ""),
      escapeExcelCell(t.waitingOn ?? ""),
      waitingDays,
      escapeExcelCell(closed ? "" : (t.nextFollowUpDate ?? "")),
      escapeExcelCell(t.dueDate ?? ""),
      escapeExcelCell(closureByTask.get(t.id) ?? ""),
    ]);
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

type ImportColumn =
  | "parent"
  | "title"
  | "description"
  | "status"
  | "type"
  | "priority"
  | "assignee"
  | "reviewer"
  | "startDate"
  | "dueDate"
  | "nextFollowUpDate"
  | "nextAction"
  | "waitingOn"
  | "estimateHours";

const IMPORT_HEADERS: Record<ImportColumn, { en: string; zh: string; aliases: string[] }> = {
  parent: { en: "Parent", zh: "所属主任务", aliases: ["parent", "parent key", "parent task", "所属主任务", "父任务", "主任务"] },
  title: { en: "Title", zh: "标题", aliases: ["title", "标题", "任务标题", "名称"] },
  description: { en: "Description", zh: "描述", aliases: ["description", "desc", "描述", "任务描述"] },
  status: { en: "Status", zh: "状态", aliases: ["status", "状态"] },
  type: { en: "Type", zh: "类型", aliases: ["type", "类型"] },
  priority: { en: "Priority", zh: "优先级", aliases: ["priority", "优先级"] },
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
};
const IMPORT_COLUMNS = Object.keys(IMPORT_HEADERS) as ImportColumn[];
const REQUIRED_IMPORT_COLUMNS: ImportColumn[] = ["title"];

export async function buildTaskImportTemplate(locale: string): Promise<Buffer> {
  const zh = locale.startsWith("zh");
  const meta = await getTaskMeta();
  const openStatuses = meta.statuses.filter((s) => s.category !== "done" && s.category !== "cancelled");
  const defaultStatus = openStatuses[0]?.key ?? "todo";
  const defaultType = meta.types[0]?.key ?? "task";
  const defaultPriority = meta.priorities[Math.floor(meta.priorities.length / 2)]?.key ?? meta.priorities[0]?.key ?? "medium";

  const wb = new ExcelJS.Workbook();
  wb.creator = "EngDeck";
  const ws = wb.addWorksheet(zh ? "任务导入" : "Tasks");
  ws.columns = IMPORT_COLUMNS.map((c) => ({
    header: (zh ? IMPORT_HEADERS[c].zh : IMPORT_HEADERS[c].en) + (REQUIRED_IMPORT_COLUMNS.includes(c) ? " *" : ""),
    key: c,
    width: c === "title" || c === "description" || c === "nextAction" ? 32 : 18,
  }));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2563EB" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];

  ws.addRow({
    title: zh ? "示例任务：核对现场采购清单" : "Sample task: verify procurement list",
    description: zh ? "可填写背景说明或验收要求" : "Optional background or acceptance criteria",
    status: defaultStatus,
    type: defaultType,
    priority: defaultPriority,
    parent: "",
    assignee: "",
    reviewer: "",
    startDate: "",
    dueDate: "",
    nextFollowUpDate: "",
    nextAction: zh ? "联系供应商确认交期" : "Confirm delivery date with vendor",
    waitingOn: "",
    estimateHours: 4,
  });

  ws.getColumn("startDate").numFmt = "@";
  ws.getColumn("dueDate").numFmt = "@";
  ws.getColumn("nextFollowUpDate").numFmt = "@";

  const help = wb.addWorksheet(zh ? "说明" : "Instructions");
  help.getColumn(1).width = 100;
  const lines = zh
    ? [
        "任务导入填写说明",
        "· 带 * 的“标题”列为必填，单条最多 500 个字符。",
        "· 状态、类型、优先级支持填写系统标识（如 todo / task / medium）或名称；留空使用默认状态。",
        "· 负责人和确认人请填写项目成员的用户名（username），留空则不指定。",
        "· 日期列（开始日期、截止日期、下次跟进日期）请使用 YYYY-MM-DD 格式。",
        "· 请保留第一行表头，示例行可直接修改或删除。单次最多导入 1000 行。",
      ]
    : [
        "How to fill in this template",
        "· Columns marked * (Title) are required (max 500 characters).",
        "· Status, Type, and Priority match either key (e.g. todo / task / medium) or name; empty uses defaults.",
        "· Assignee and Confirmer match a project member's username; leave empty to unassign.",
        "· Date columns (Start Date, Due Date, Next Follow-Up Date) must use YYYY-MM-DD format.",
        "· Keep the header row; overwrite or delete the example row. Up to 1000 rows per import.",
      ];
  lines.forEach((line, i) => {
    const row = help.addRow([line]);
    if (i === 0) row.font = { bold: true, size: 13 };
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export type TaskImportErrorCode =
  | "title_required"
  | "title_too_long"
  | "status_unknown"
  | "status_closed"
  | "type_unknown"
  | "priority_unknown"
  | "assignee_unknown"
  | "parent_unknown"
  | "parent_depth_exceeded"
  | "reviewer_unknown"
  | "start_date_invalid"
  | "due_date_invalid"
  | "date_order_invalid"
  | "follow_up_date_invalid"
  | "estimate_invalid";

export type TaskImportRow = {
  row: number;
  parent: string | null;
  title: string;
  status: string | null;
  type: string | null;
  priority: string | null;
  assignee: string | null;
  reviewer: string | null;
  dueDate: string | null;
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

async function readTaskRows(data: ArrayBuffer) {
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

  const colIndex = new Map<ImportColumn, number>();
  ws.getRow(1).eachCell((cell, col) => {
    const text = normHeader(cell.text ?? "");
    const match = IMPORT_COLUMNS.find((c) => IMPORT_HEADERS[c].aliases.includes(text));
    if (match && !colIndex.has(match)) colIndex.set(match, col);
  });
  const missing = REQUIRED_IMPORT_COLUMNS.filter((c) => !colIndex.has(c));
  if (missing.length) {
    throw new ApiError("bad_request", `Missing columns: ${missing.join(", ")}`, { code: "missing_columns", columns: missing });
  }

  const rows: { row: number; values: Record<ImportColumn, string> }[] = [];
  ws.eachRow({ includeEmpty: false }, (r, n) => {
    if (n === 1) return;
    const values = Object.fromEntries(
      IMPORT_COLUMNS.map((c) => {
        if (!colIndex.has(c)) return [c, ""];
        const cell = r.getCell(colIndex.get(c)!);
        return [c, DATE_COLUMNS.has(c) ? readDateCell(cell) : (cell.text ?? "").trim()];
      }),
    ) as Record<ImportColumn, string>;
    if (Object.values(values).every((v) => !v)) return;
    rows.push({ row: n, values });
  });

  if (rows.length > MAX_IMPORT_ROWS) {
    throw new ApiError("bad_request", `At most ${MAX_IMPORT_ROWS} rows per import`, { code: "too_many_rows" });
  }
  return rows;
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

  const rawRows = await readTaskRows(buffer);

  const [statuses, types, priorities, members, existingTasks] = await Promise.all([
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
    db
      .select({ id: schema.users.id, username: schema.users.username, displayName: schema.users.displayName })
      .from(schema.projectMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.projectMembers.userId))
      .where(and(eq(schema.projectMembers.projectId, project.id), eq(schema.users.isActive, true))),
    db
      .select({ id: schema.tasks.id, number: schema.tasks.number, parentId: schema.tasks.parentId })
      .from(schema.tasks)
      .where(and(eq(schema.tasks.projectId, project.id), isNull(schema.tasks.deletedAt))),
  ]);

  const statusLookup = new Map<string, (typeof statuses)[number]>();
  for (const s of statuses) {
    for (const k of [s.key.toLowerCase(), s.name.trim().toLowerCase()]) {
      if (!statusLookup.has(k)) statusLookup.set(k, s);
    }
  }
  const defaultStatus = statuses.find((s) => s.category === "todo") ?? statuses.find((s) => s.category !== "done" && s.category !== "cancelled");
  if (!defaultStatus) throw new ApiError("internal", "No default status configured");

  const typeLookup = new Map<string, (typeof types)[number]>();
  for (const ty of types) {
    for (const k of [ty.key.toLowerCase(), ty.name.trim().toLowerCase()]) {
      if (!typeLookup.has(k)) typeLookup.set(k, ty);
    }
  }

  const priorityLookup = new Map<string, (typeof priorities)[number]>();
  for (const p of priorities) {
    for (const k of [p.key.toLowerCase(), p.name.trim().toLowerCase()]) {
      if (!priorityLookup.has(k)) priorityLookup.set(k, p);
    }
  }

  const memberByUsername = new Map(members.map((m) => [m.username.trim().toLowerCase(), m]));
  const existingById = new Map(existingTasks.map((t) => [t.id, t]));
  const existingByKey = new Map(existingTasks.map((t) => [`${project.key.toUpperCase()}-${t.number}`, t]));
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

  type ParsedRow = TaskImportRow & {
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
  };

  const rows: ParsedRow[] = rawRows.map(({ row, values: v }) => {
    const errors: TaskImportErrorCode[] = [];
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

    const normUser = (s: string) => s.replace(/^@/, "").trim().toLowerCase();
    const assigneeMatch = v.assignee ? memberByUsername.get(normUser(v.assignee)) : null;
    if (v.assignee && !assigneeMatch) errors.push("assignee_unknown");

    const reviewerMatch = v.reviewer ? memberByUsername.get(normUser(v.reviewer)) : null;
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

    return {
      row,
      parent: parentMatch?.key ?? (v.parent || null),
      parentId: parentMatch?.id ?? null,
      title: v.title.slice(0, 500),
      description: v.description ? v.description.slice(0, 100_000) : null,
      status: statusMatch?.name ?? (v.status || null),
      type: typeMatch?.name ?? (v.type || null),
      priority: priorityMatch?.name ?? (v.priority || null),
      assignee: assigneeMatch?.displayName ?? (v.assignee || null),
      reviewer: reviewerMatch?.displayName ?? (v.reviewer || null),
      statusId: statusMatch?.id ?? defaultStatus.id,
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
      errors,
    };
  });

  const valid = rows.filter((r) => !r.errors.length);
  let created = 0;

  if (!opts.dryRun && valid.length) {
    await db.transaction(async (tx) => {
      const [{ seq }] = await tx
        .update(schema.projects)
        .set({ taskSeq: sql`${schema.projects.taskSeq} + ${valid.length}` })
        .where(eq(schema.projects.id, project.id))
        .returning({ seq: schema.projects.taskSeq });
      const startNumber = seq - valid.length + 1;

      const inserted = await tx
        .insert(schema.tasks)
        .values(
          valid.map((r, i) => ({
            projectId: project.id,
            parentId: r.parentId,
            number: startNumber + i,
            sortOrder: startNumber + i,
            title: r.title,
            description: r.description,
            statusId: r.statusId,
            typeId: r.typeId,
            priorityId: r.priorityId,
            assigneeId: r.assigneeId,
            reviewerId: r.reviewerId,
            creatorId: actor.user.id,
            startDate: r.startDate,
            dueDate: r.dueDate,
            nextFollowUpDate: r.nextFollowUpDate,
            nextAction: r.nextAction,
            waitingOn: r.waitingOn,
            estimateHours: r.estimateHours,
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
      created = inserted.length;
    });
  }

  return {
    dryRun: opts.dryRun,
    projectKey: project.key,
    total: rows.length,
    valid: valid.length,
    invalid: rows.length - valid.length,
    created,
    rows: rows.map(
      ({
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
        ...preview
      }) => {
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
        return preview;
      },
    ),
  };
}

export type TaskImportResult = Awaited<ReturnType<typeof importTasksWorkbook>>;
