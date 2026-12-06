import "server-only";
import { z } from "zod";
import { DISCIPLINE_CODE_RE } from "@/lib/doc-engineering";
import { taskActivity } from "../../services/activity";
import { getTaskMeta, getTaskMetaForProject } from "../../services/meta";
import { moveTask } from "../../services/project-views";
import { visibleProjectIds } from "../../services/projects";
import { ApiError } from "../../errors";
import { listTaskClosures } from "../../services/closures";
import {
  bulkUpdateTasks,
  bulkUpdateTasksInput,
  closureInput,
  createTask,
  createTaskInput,
  deleteTask,
  getTask,
  listTasks,
  listTasksQuery,
  sourceRefInput,
  updateTask,
  updateTaskInput,
  type TaskDTO,
} from "../../services/tasks";
import { date, defineTool, ref } from "../define";
import { compactTask, fullTask, metaId, projectId, userId } from "../resolve";

const nullableRef = ref.nullable();
const taskCompact = (t: TaskDTO) => ({ ...compactTask(t), discipline: t.discipline });
const taskFull = (t: TaskDTO) => ({ ...fullTask(t), discipline: t.discipline, sourceRef: t.sourceRef, externalPartyId: t.externalPartyId, externalParty: t.externalParty });

export const taskTools = [
  defineTool({
    name: "list_task_options",
    title: "List task statuses, types and priorities",
    description:
      "Returns the configured task statuses (with category todo/in_progress/review/done/cancelled), types and priorities. Pass `project` to include project-specific statuses and types. Tools accept their `key` (e.g. status \"in_progress\") wherever a status, type or priority is expected.",
    input: { project: ref.optional().describe("Optional project key or id to include project-specific statuses and types") },
    readOnly: true,
    run: async (actor, a) => {
      const pid = a.project === undefined ? undefined : await projectId(actor, a.project);
      const meta = pid !== undefined ? await getTaskMetaForProject(pid) : await getTaskMeta();
      return {
        statuses: meta.statuses.map(({ id, key, name, category }) => ({ id, key, name, category })),
        types: meta.types.map(({ id, key, name }) => ({ id, key, name })),
        priorities: meta.priorities.map(({ id, key, name, level }) => ({ id, key, name, level })),
      };
    },
  }),

  defineTool({
    name: "search_tasks",
    title: "Search tasks",
    description:
      "Lists tasks visible to you. Filter by scope (assigned to me / created by me / I confirm / all), free text (also matches follow-ups) or task key, project key, discipline code, status keys, assignee (username, `me` or `none`), open/closed state, due window and next follow-up date. Returns compact rows plus paging info; use get_task for full details.",
    input: {
      scope: z.enum(["assigned", "created", "reviewing", "all"]).default("all").describe("Relative to you"),
      query: z.string().optional().describe("Matches title, description, follow-ups, or an exact task key like PJ-12"),
      project: ref.optional().describe("Project key or id; archived projects are only searched when given explicitly"),
      discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).optional().describe("Discipline code from list_disciplines"),
      status: z.array(ref).optional().describe("Status keys or ids; overrides `state`"),
      priority: z.array(ref).optional().describe("Priority keys or ids"),
      type: z.array(ref).optional().describe("Type keys or ids"),
      assignee: ref.optional().describe("Username, user id, `me`, or `none` for unassigned"),
      state: z.enum(["open", "closed", "all"]).default("open"),
      due: z.enum(["overdue", "week", "none"]).optional().describe("overdue, due within 7 days, or without due date"),
      followUp: z.enum(["due", "overdue", "today", "week", "none"]).optional().describe("next follow-up date (`due` = today or overdue), excluding closed tasks except for none"),
      waiting: z.enum(["true", "false"]).optional().describe("`true` for tasks with waitingOn or waitingSince set"),
      level: z.enum(["all", "top", "sub"]).default("all").describe("Hierarchy filter: all, top (master tasks only), or sub (subtasks only)"),
      parent: ref.optional().describe("Filter subtasks belonging to this parent task key or id"),
      sort: z.enum(["updated", "created", "due", "followUp", "priority", "key"]).default("updated"),
      order: z.enum(["asc", "desc"]).optional(),
      page: z.number().int().min(1).default(1),
      pageSize: z.number().int().min(1).max(100).default(25),
    },
    readOnly: true,
    run: async (actor, a) => {
      const resolvedPid = a.project === undefined ? undefined : await projectId(actor, a.project);
      const visIds = resolvedPid === undefined ? await visibleProjectIds(actor) : undefined;
      const metaOpts = { projectId: resolvedPid, visibleProjectIds: visIds };
      const ids = async (kind: "statuses" | "types" | "priorities", refs?: (string | number)[]) => {
        if (!refs?.length) return undefined;
        const resolved = await Promise.all(
          refs.map(async (r) => {
            const id = await metaId(kind, r, metaOpts);
            if (id == null) throw new ApiError("bad_request", `Invalid ${kind} filter "${r}"`);
            return id;
          }),
        );
        return resolved.join(",");
      };
      const assignee = a.assignee === undefined ? undefined : await userId(actor, a.assignee);
      const query = listTasksQuery.parse({
        scope: a.scope,
        q: a.query,
        project: a.project === undefined ? undefined : String(a.project),
        discipline: a.discipline,
        status: await ids("statuses", a.status),
        type: await ids("types", a.type),
        priority: await ids("priorities", a.priority),
        assignee: assignee === null ? "none" : assignee,
        state: a.state,
        due: a.due,
        followUp: a.followUp,
        waiting: a.waiting,
        level: a.level,
        parent: a.parent === undefined ? undefined : String(a.parent),
        sort: a.sort,
        order: a.order,
        page: a.page,
        pageSize: a.pageSize,
      });
      const res = await listTasks(actor, query);
      return { total: res.total, page: res.page, pageSize: res.pageSize, tasks: res.items.map(taskCompact) };
    },
  }),

  defineTool({
    name: "get_task",
    title: "Get task",
    description: "Returns full task details (including discipline, sourceRef, externalPartyId, externalParty, updatedAt, latest progress, and closure history) by key (PJ-12) or id.",
    input: { task: ref.describe("Task key like PJ-12, or id") },
    readOnly: true,
    run: async (actor, a) => {
      const t = await getTask(actor, a.task);
      const closures = await listTaskClosures(actor, a.task);
      return { ...taskFull(t), closures, canEdit: t.canEdit };
    },
  }),

  defineTool({
    name: "create_task",
    title: "Create task",
    description:
      "Creates a task in a project. Supports descriptionFormat='html' (default, clean HTML starting with <, including <table>) or 'markdown' (converted to HTML including GFM tables), optional discipline code, idempotencyKey (deduplicated per project), and structured sourceRef. Returns the created task (with deduplicated: true if matched).",
    input: {
      project: ref.describe("Project key or id"),
      title: z.string().min(1).max(500),
      description: z.string().max(100_000).optional().describe("Clean HTML (default, supports <table>) or Markdown when descriptionFormat='markdown'"),
      descriptionFormat: z.enum(["html", "markdown"]).default("html").optional().describe("'html' (default) or 'markdown' (converted to HTML including GFM tables)"),
      discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullable().optional().describe("Engineering discipline code from list_disciplines"),
      status: ref.optional().describe("Defaults to the first to-do status"),
      type: ref.optional(),
      priority: ref.optional(),
      assignee: ref.optional(),
      reviewer: ref.optional(),
      parent: ref.optional().describe("Parent task key or id to create a subtask"),
      startDate: date.optional(),
      dueDate: date.optional(),
      waitingSince: date.optional(),
      nextFollowUpDate: date.optional(),
      nextAction: z.string().trim().max(500).nullable().optional(),
      waitingOn: z.string().trim().max(200).nullable().optional(),
      externalPartyId: z.number().int().positive().nullable().optional().describe("Optional external party id from list_external_parties; auto-fills waitingOn if omitted"),
      completionCriteria: z.string().trim().max(20_000).nullable().optional(),
      latestProgressSummary: z.string().trim().max(500).nullable().optional().describe("Latest progress summary shown in the execution plan card, or null to clear"),
      closure: closureInput.optional(),
      estimateHours: z.number().min(0).max(100_000).optional(),
      idempotencyKey: z.string().trim().min(1).max(128).nullable().optional().describe("Optional client idempotency key (per project) for safe retries"),
      sourceRef: sourceRefInput.nullable().optional().describe("Traceability source metadata: { kind, subject?, sender?, date?, ref?, url? }"),
    },
    run: async (actor, a) => {
      const pid = await projectId(actor, a.project);
      const input = createTaskInput.parse({
        projectId: pid,
        title: a.title,
        description: a.description,
        descriptionFormat: a.descriptionFormat,
        discipline: a.discipline,
        statusId:
          a.status === undefined
            ? undefined
            : ((await metaId("statuses", a.status, { projectId: pid })) ??
              (() => {
                throw new ApiError("bad_request", `Invalid status "${a.status}"`);
              })()),
        typeId: await metaId("types", a.type, { projectId: pid }),
        priorityId: await metaId("priorities", a.priority),
        assigneeId: await userId(actor, a.assignee),
        reviewerId: await userId(actor, a.reviewer),
        parentId: a.parent === undefined ? undefined : a.parent === null || a.parent === "none" || a.parent === "" ? null : (await getTask(actor, a.parent)).id,
        startDate: a.startDate,
        dueDate: a.dueDate,
        waitingSince: a.waitingSince,
        nextFollowUpDate: a.nextFollowUpDate,
        nextAction: a.nextAction,
        waitingOn: a.waitingOn,
        externalPartyId: a.externalPartyId,
        completionCriteria: a.completionCriteria,
        latestProgressSummary: a.latestProgressSummary,
        closure: a.closure,
        estimateHours: a.estimateHours,
        idempotencyKey: a.idempotencyKey,
        sourceRef: a.sourceRef,
      });
      const created = await createTask(actor, input);
      return { ...taskFull(created), ...(created.deduplicated ? { deduplicated: true } : {}) };
    },
  }),

  defineTool({
    name: "update_task",
    title: "Update task",
    description:
      "Updates any subset of a task's fields. Supports descriptionFormat ('html' | 'markdown'), discipline, sourceRef, and expectedUpdatedAt (ISO timestamp from get_task.updatedAt for 409 optimistic concurrency). Pass null to clear an optional field. Returns the updated task.",
    input: {
      task: ref.describe("Task key like PJ-12, or id"),
      title: z.string().min(1).max(500).optional(),
      description: z.string().max(100_000).nullable().optional(),
      descriptionFormat: z.enum(["html", "markdown"]).optional().describe("'html' (default) or 'markdown' (converted to HTML including GFM tables)"),
      discipline: z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullable().optional().describe("Discipline code from list_disciplines, or null to clear"),
      status: ref.optional().describe("Status key, e.g. in_progress, review, done"),
      type: nullableRef.optional(),
      priority: nullableRef.optional(),
      assignee: nullableRef.optional().describe("Username, `me`, or null"),
      reviewer: nullableRef.optional(),
      parent: nullableRef.optional().describe("Parent task key or id to attach as a subtask (max depth 3), or null to promote to top-level"),
      startDate: date.nullable().optional(),
      dueDate: date.nullable().optional(),
      waitingSince: date.nullable().optional(),
      nextFollowUpDate: date.nullable().optional(),
      nextAction: z.string().trim().max(500).nullable().optional(),
      waitingOn: z.string().trim().max(200).nullable().optional(),
      externalPartyId: z.number().int().positive().nullable().optional().describe("Optional external party id from list_external_parties; auto-fills waitingOn if omitted"),
      completionCriteria: z.string().trim().max(20_000).nullable().optional(),
      closure: closureInput.optional(),
      estimateHours: z.number().min(0).max(100_000).nullable().optional(),
      expectedUpdatedAt: z.iso.datetime().optional().describe("ISO timestamp from get_task.updatedAt for optimistic concurrency check"),
      sourceRef: sourceRefInput.nullable().optional().describe("Traceability source metadata, or null to clear"),
    },
    run: async (actor, a) => {
      const needsProjectMeta = a.status !== undefined || (a.type !== undefined && a.type !== null && a.type !== "none" && a.type !== "");
      const existingProjectId = needsProjectMeta ? (await getTask(actor, a.task)).project.id : undefined;
      const input = updateTaskInput.parse({
        title: a.title,
        description: a.description,
        descriptionFormat: a.descriptionFormat,
        discipline: a.discipline,
        statusId: a.status === undefined ? undefined : await metaId("statuses", a.status, { projectId: existingProjectId }),
        typeId: await metaId("types", a.type, { projectId: existingProjectId }),
        priorityId: await metaId("priorities", a.priority),
        assigneeId: await userId(actor, a.assignee),
        reviewerId: await userId(actor, a.reviewer),
        parentId: a.parent === undefined ? undefined : a.parent === null || a.parent === "none" || a.parent === "" ? null : (await getTask(actor, a.parent)).id,
        startDate: a.startDate,
        dueDate: a.dueDate,
        waitingSince: a.waitingSince,
        nextFollowUpDate: a.nextFollowUpDate,
        nextAction: a.nextAction,
        waitingOn: a.waitingOn,
        externalPartyId: a.externalPartyId,
        completionCriteria: a.completionCriteria,
        closure: a.closure,
        estimateHours: a.estimateHours,
        expectedUpdatedAt: a.expectedUpdatedAt,
        sourceRef: a.sourceRef,
      });
      return taskFull(await updateTask(actor, a.task, input));
    },
  }),

  defineTool({
    name: "bulk_update_tasks",
    title: "Bulk update tasks",
    description:
      "Updates status (open statuses only), assignee, priority, nextFollowUpDate, waitingOn, or parent across up to 50 tasks in one transaction. At least one update field is required.",
    input: {
      tasks: z.array(ref).min(1).max(50).describe("1..50 task keys (like PJ-12) or numeric ids"),
      status: ref.optional().describe("Open status key or id (closed statuses are rejected)"),
      assignee: nullableRef.optional().describe("Username, `me`, id, or null/'none' to clear"),
      priority: nullableRef.optional().describe("Priority key or id, or null/'none' to clear"),
      nextFollowUpDate: date.nullable().optional().describe("Next follow-up YYYY-MM-DD, or null to clear"),
      waitingOn: z.string().trim().max(200).nullable().optional().describe("External waiting party, or null to clear"),
      parent: nullableRef.optional().describe("Parent task key/id (max depth 3), or null/'none' to promote"),
    },
    run: async (actor, a) => {
      const resolvedTasks = await Promise.all(a.tasks.map((t) => getTask(actor, t)));
      const taskIds = [...new Set(resolvedTasks.map((t) => t.id))];
      const projectIds = [...new Set(resolvedTasks.map((t) => t.project.id))];
      let statusId: number | undefined;
      if (a.status !== undefined) {
        const metaOpts =
          projectIds.length === 1
            ? { projectId: projectIds[0] }
            : { visibleProjectIds: await visibleProjectIds(actor) };
        const resolvedStatus = await metaId("statuses", a.status, metaOpts);
        if (resolvedStatus == null) throw new ApiError("bad_request", `Invalid status "${a.status}"`);
        statusId = resolvedStatus;
      }
      const parentId =
        a.parent === undefined
          ? undefined
          : a.parent === null || a.parent === "none" || a.parent === ""
            ? null
            : (await getTask(actor, a.parent)).id;
      const input = bulkUpdateTasksInput.parse({
        taskIds,
        statusId,
        assigneeId: await userId(actor, a.assignee),
        priorityId: await metaId("priorities", a.priority),
        nextFollowUpDate: a.nextFollowUpDate,
        waitingOn: a.waitingOn,
        parentId,
      });
      return bulkUpdateTasks(actor, input);
    },
  }),

  defineTool({
    name: "move_task",
    title: "Move task on board",
    description:
      "Moves a task to a board column (status) and optionally reorders it within that column. Uses the same path as the kanban UI. Prefer this over update_task when changing status as a board move. `before` places the task before another task already in the destination column; omit to append. Recorded as via agent.",
    input: {
      task: ref.describe("Task key like PJ-12, or id"),
      status: ref.describe("Destination status key or id (from list_task_options)"),
      before: ref.optional().describe("Task key/id to insert before in the destination column"),
      orderedIds: z
        .array(z.number().int().positive())
        .max(1000)
        .optional()
        .describe("Full ordered list of task ids in the destination column after the move (overrides `before`)"),
      closure: closureInput.optional().describe("Required result when moving the task into a closed status; evidence is optional"),
    },
    run: async (actor, a) => {
      const moving = await getTask(actor, a.task);
      const statusId = await metaId("statuses", a.status, { projectId: moving.project.id });
      if (!statusId) throw new ApiError("bad_request", "Unknown status");
      if (a.orderedIds !== undefined) {
        const orderedIds = a.orderedIds.includes(moving.id) ? a.orderedIds : [...a.orderedIds, moving.id];
        return taskFull(await moveTask(actor, moving.id, { statusId, orderedIds, closure: a.closure }));
      }
      const beforeId = a.before !== undefined ? (await getTask(actor, a.before)).id : undefined;
      return taskFull(await moveTask(actor, moving.id, { statusId, beforeId, closure: a.closure }));
    },
  }),

  defineTool({
    name: "delete_task",
    title: "Delete task",
    description: "Deletes a task (soft delete). Only the creator or project owners/admins may do this. By default blocks if active subtasks exist unless subtaskStrategy is promote or cascade.",
    input: {
      task: ref.describe("Task key like PJ-12, or id"),
      subtaskStrategy: z
        .enum(["block", "promote", "cascade"])
        .default("block")
        .describe("How to handle active subtasks: block (default 409), promote to top-level, or cascade delete"),
    },
    destructive: true,
    run: async (actor, a) => {
      await deleteTask(actor, a.task, { subtaskStrategy: a.subtaskStrategy });
      return { deleted: true, task: String(a.task), subtaskStrategy: a.subtaskStrategy };
    },
  }),

  defineTool({
    name: "get_task_history",
    title: "Get task change log",
    description: "Returns the task's change log (newest first): who changed which field from what to what, and whether it was done via agent.",
    input: { task: ref, limit: z.number().int().min(1).max(200).default(50) },
    readOnly: true,
    run: async (actor, a) =>
      (await taskActivity(actor, a.task, a.limit)).map((e) => ({
        at: e.createdAt,
        actor: e.actor ? `${e.actor.displayName} (@${e.actor.username})` : null,
        action: e.action,
        changes: e.changes,
        meta: e.meta,
        viaAgent: e.viaAgent,
      })),
  }),
];
