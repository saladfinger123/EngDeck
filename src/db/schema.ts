import { relations, sql } from "drizzle-orm";
import type { DocAiPolicy, DocStatus, DocType } from "@/lib/doc-engineering";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const userRole = pgEnum("user_role", ["super_admin", "employee"]);
export const projectStatus = pgEnum("project_status", ["active", "archived"]);
export const projectMemberRole = pgEnum("project_member_role", ["owner", "admin", "member", "viewer"]);
export const statusCategory = pgEnum("status_category", ["todo", "in_progress", "review", "done", "cancelled"]);
export const closureCategory = pgEnum("closure_category", ["done", "cancelled"]);
export const milestoneStatus = pgEnum("milestone_status", ["open", "closed"]);
export const dependencyType = pgEnum("dependency_type", ["blocks", "relates"]);
export const entityType = pgEnum("entity_type", [
  "task",
  "project",
  "user",
  "department",
  "milestone",
  "doc",
  "comment",
  "work_log",
  "handoff",
]);
export const docScope = pgEnum("doc_scope", ["org", "department", "project"]);
export const handoffStatus = pgEnum("handoff_status", ["pending", "accepted", "rejected"]);
export const customFieldType = pgEnum("custom_field_type", ["text", "number", "date", "select", "multi_select", "user"]);

// ── Organization ────────────────────────────────────────────────────────────

export const disciplines = pgTable(
  "disciplines",
  {
    id: serial("id").primaryKey(),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 80 }).notNull(),
    nameEn: varchar("name_en", { length: 80 }),
    description: text("description"),
    sortOrder: integer("sort_order").notNull().default(0),
    isSystem: boolean("is_system").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex("disciplines_code_uq").on(t.code)],
);

export const departments = pgTable(
  "departments",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    code: varchar("code", { length: 32 }),
    hasDocSpace: boolean("has_doc_space").notNull().default(false),
    description: text("description"),
    parentId: integer("parent_id"),
    leaderId: integer("leader_id"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("departments_parent_idx").on(t.parentId)],
);

export type NotificationPrefs = {
  disabledTypes?: string[];
};

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    username: varchar("username", { length: 64 }).notNull(),
    displayName: varchar("display_name", { length: 120 }).notNull(),
    email: varchar("email", { length: 255 }),
    phone: varchar("phone", { length: 32 }),
    title: varchar("title", { length: 120 }),
    passwordHash: text("password_hash").notNull(),
    role: userRole("role").notNull().default("employee"),
    departmentId: integer("department_id").references(() => departments.id, { onDelete: "set null" }),
    locale: varchar("locale", { length: 10 }),
    theme: varchar("theme", { length: 10 }),
    avatarColor: varchar("avatar_color", { length: 16 }),
    isActive: boolean("is_active").notNull().default(true),
    notificationPrefs: jsonb("notification_prefs").$type<NotificationPrefs>().notNull().default({}),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_username_uq").on(sql`lower(${t.username})`), index("users_department_idx").on(t.departmentId)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: varchar("id", { length: 64 }).primaryKey(), // sha256 of the cookie token
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    userAgent: text("user_agent"),
    ip: varchar("ip", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const apiKeys = pgTable(
  "api_keys",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    prefix: varchar("prefix", { length: 16 }).notNull(),
    keyHash: varchar("key_hash", { length: 64 }).notNull(),
    accessMode: varchar("access_mode", { length: 20 }).notNull().default("standard"),
    allowedProjectIds: integer("allowed_project_ids").array(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("api_keys_hash_uq").on(t.keyHash),
    index("api_keys_user_idx").on(t.userId),
    check("api_keys_access_mode_check", sql`${t.accessMode} IN ('read_only', 'standard', 'full')`),
  ],
);

// ── Projects ────────────────────────────────────────────────────────────────

export type ProjectWorkflowRules = {
  requireReviewerOnReview?: boolean;
  requireEvidenceOnReview?: boolean;
  requiredCustomFieldsByType?: Record<string, string[]>;
};

export const projects = pgTable(
  "projects",
  {
    id: serial("id").primaryKey(),
    key: varchar("key", { length: 12 }).notNull(),
    name: varchar("name", { length: 200 }).notNull(),
    description: text("description"),
    color: varchar("color", { length: 16 }),
    icon: varchar("icon", { length: 32 }),
    status: projectStatus("status").notNull().default("active"),
    ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
    departmentId: integer("department_id").references(() => departments.id, { onDelete: "set null" }),
    taskSeq: integer("task_seq").notNull().default(0),
    startDate: date("start_date"),
    endDate: date("end_date"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    waitingWarnDays: integer("waiting_warn_days").notNull().default(5),
    waitingEscalateDays: integer("waiting_escalate_days").notNull().default(10),
    weekStartDay: smallint("week_start_day").notNull().default(1),
    workflowRules: jsonb("workflow_rules").$type<ProjectWorkflowRules>().notNull().default({}),
    createdById: integer("created_by_id").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("projects_key_uq").on(t.key),
    index("projects_status_idx").on(t.status),
    check("projects_week_start_day_check", sql`${t.weekStartDay} IN (0, 1)`),
  ],
);

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: projectMemberRole("role").notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] }), index("project_members_user_idx").on(t.userId)],
);

/** projectId = null means a global default available to every project. */
export const taskStatuses = pgTable("task_statuses", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
  key: varchar("key", { length: 40 }).notNull(),
  name: varchar("name", { length: 80 }).notNull(),
  category: statusCategory("category").notNull(),
  color: varchar("color", { length: 16 }).notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isSystem: boolean("is_system").notNull().default(false),
  ...timestamps,
});

export const taskTypes = pgTable("task_types", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
  key: varchar("key", { length: 40 }).notNull(),
  name: varchar("name", { length: 80 }).notNull(),
  color: varchar("color", { length: 16 }).notNull(),
  icon: varchar("icon", { length: 40 }),
  sortOrder: integer("sort_order").notNull().default(0),
  isSystem: boolean("is_system").notNull().default(false),
  ...timestamps,
});

export const taskPriorities = pgTable("task_priorities", {
  id: serial("id").primaryKey(),
  key: varchar("key", { length: 40 }).notNull(),
  name: varchar("name", { length: 80 }).notNull(),
  color: varchar("color", { length: 16 }).notNull(),
  /** Higher = more urgent; used for sorting. */
  level: integer("level").notNull(),
  isSystem: boolean("is_system").notNull().default(false),
  ...timestamps,
});

export const milestones = pgTable(
  "milestones",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 200 }).notNull(),
    description: text("description"),
    startDate: date("start_date"),
    dueDate: date("due_date"),
    status: milestoneStatus("status").notNull().default("open"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("milestones_project_idx").on(t.projectId)],
);

export const customFieldDefs = pgTable(
  "custom_field_defs",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 60 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    type: customFieldType("type").notNull(),
    options: jsonb("options").$type<{ value: string; label: string; color?: string }[]>(),
    required: boolean("required").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("custom_field_defs_project_idx").on(t.projectId)],
);

export const externalParties = pgTable(
  "external_parties",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    shortCode: varchar("short_code", { length: 40 }),
    company: varchar("company", { length: 160 }),
    discipline: varchar("discipline", { length: 32 }),
    contactName: varchar("contact_name", { length: 120 }),
    email: varchar("email", { length: 255 }),
    phone: varchar("phone", { length: 40 }),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("external_parties_project_idx").on(t.projectId)],
);

// ── Tasks ───────────────────────────────────────────────────────────────────

export type SourceRef = {
  kind: "email" | "meeting" | "rfq" | "document" | "other";
  subject?: string;
  sender?: string;
  date?: string;
  ref?: string;
  url?: string;
};

export const tasks = pgTable(
  "tasks",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** Per-project sequence; displayed as `${project.key}-${number}`. */
    number: integer("number").notNull(),
    title: varchar("title", { length: 500 }).notNull(),
    description: text("description"),
    statusId: integer("status_id")
      .notNull()
      .references(() => taskStatuses.id),
    typeId: integer("type_id").references(() => taskTypes.id, { onDelete: "set null" }),
    priorityId: integer("priority_id").references(() => taskPriorities.id, { onDelete: "set null" }),
    assigneeId: integer("assignee_id").references(() => users.id, { onDelete: "set null" }),
    reviewerId: integer("reviewer_id").references(() => users.id, { onDelete: "set null" }),
    creatorId: integer("creator_id").references(() => users.id, { onDelete: "set null" }),
    milestoneId: integer("milestone_id").references(() => milestones.id, { onDelete: "set null" }),
    parentId: integer("parent_id"),
    startDate: date("start_date"),
    dueDate: date("due_date"),
    waitingSince: date("waiting_since"),
    nextFollowUpDate: date("next_follow_up_date"),
    nextAction: varchar("next_action", { length: 500 }),
    waitingOn: varchar("waiting_on", { length: 200 }),
    externalPartyId: integer("external_party_id").references(() => externalParties.id, { onDelete: "set null" }),
    completionCriteria: text("completion_criteria"),
    latestProgressSummary: varchar("latest_progress_summary", { length: 500 }),
    latestProgressAt: timestamp("latest_progress_at", { withTimezone: true }),
    estimateHours: numeric("estimate_hours", { precision: 8, scale: 2 }),
    sortOrder: integer("sort_order").notNull().default(0),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>().notNull().default({}),
    discipline: varchar("discipline", { length: 32 }),
    idempotencyKey: varchar("idempotency_key", { length: 128 }),
    sourceRef: jsonb("source_ref").$type<SourceRef>(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("tasks_project_number_uq").on(t.projectId, t.number),
    index("tasks_assignee_idx").on(t.assigneeId),
    index("tasks_reviewer_idx").on(t.reviewerId),
    index("tasks_creator_idx").on(t.creatorId),
    index("tasks_status_idx").on(t.statusId),
    index("tasks_due_idx").on(t.dueDate),
    index("tasks_next_follow_up_idx").on(t.nextFollowUpDate),
    index("tasks_parent_idx").on(t.parentId),
    index("tasks_discipline_idx").on(t.discipline),
    index("tasks_external_party_idx").on(t.externalPartyId),
    uniqueIndex("tasks_project_idem_uq")
      .on(t.projectId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null and ${t.deletedAt} is null`),
    index("tasks_title_trgm_idx").using("gin", t.title.op("gin_trgm_ops")),
    index("tasks_description_trgm_idx").using("gin", t.description.op("gin_trgm_ops")),
  ],
);

export const taskDependencies = pgTable(
  "task_dependencies",
  {
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    dependsOnId: integer("depends_on_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    type: dependencyType("type").notNull().default("blocks"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.dependsOnId] })],
);

export const labels = pgTable(
  "labels",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 60 }).notNull(),
    color: varchar("color", { length: 16 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("labels_project_idx").on(t.projectId)],
);

export const taskLabels = pgTable(
  "task_labels",
  {
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    labelId: integer("label_id")
      .notNull()
      .references(() => labels.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.labelId] })],
);

export const comments = pgTable(
  "comments",
  {
    id: serial("id").primaryKey(),
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    parentId: integer("parent_id").references((): AnyPgColumn => comments.id, { onDelete: "set null" }),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    viaAgent: boolean("via_agent").notNull().default(false),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("comments_task_idx").on(t.taskId), index("comments_parent_idx").on(t.parentId)],
);

export const commentReactions = pgTable(
  "comment_reactions",
  {
    commentId: integer("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: varchar("emoji", { length: 32 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.commentId, t.userId, t.emoji] }),
    index("comment_reactions_comment_idx").on(t.commentId),
  ],
);

/** Append-only follow-up history. The latest summary is copied to tasks in the same transaction for lists. */
export const taskFollowUps = pgTable(
  "task_follow_ups",
  {
    id: serial("id").primaryKey(),
    taskId: integer("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    summary: varchar("summary", { length: 500 }).notNull(),
    detail: text("detail"),
    idempotencyKey: varchar("idempotency_key", { length: 128 }),
    sourceRef: jsonb("source_ref").$type<SourceRef>(),
    viaAgent: boolean("via_agent").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("task_follow_ups_task_created_idx").on(t.taskId, t.createdAt, t.id),
    uniqueIndex("task_follow_ups_task_idem_uq")
      .on(t.taskId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index("task_follow_ups_summary_trgm_idx").using("gin", t.summary.op("gin_trgm_ops")),
    index("task_follow_ups_detail_trgm_idx").using("gin", t.detail.op("gin_trgm_ops")),
  ],
);

export type ClosureEvidence =
  | { kind: "doc"; id: number; label: string }
  | { kind: "attachment"; id: number; label: string }
  | { kind: "url"; url: string; label: string };

/** One immutable result per transition into a closed status. */
export const taskClosures = pgTable(
  "task_closures",
  {
    id: serial("id").primaryKey(),
    taskId: integer("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
    category: closureCategory("category").notNull(),
    result: text("result").notNull(),
    evidence: jsonb("evidence").$type<ClosureEvidence[]>().notNull().default([]),
    viaAgent: boolean("via_agent").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("task_closures_task_created_idx").on(t.taskId, t.createdAt, t.id)],
);

export const workLogs = pgTable(
  "work_logs",
  {
    id: serial("id").primaryKey(),
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "cascade" }),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hours: numeric("hours", { precision: 6, scale: 2 }).notNull(),
    workDate: date("work_date").notNull(),
    note: text("note"),
    ...timestamps,
  },
  (t) => [
    index("work_logs_task_idx").on(t.taskId),
    index("work_logs_user_date_idx").on(t.userId, t.workDate),
    index("work_logs_project_date_idx").on(t.projectId, t.workDate),
  ],
);

/** 交接单 — multi-round handoff of a task between people. */
export const handoffs = pgTable(
  "handoffs",
  {
    id: serial("id").primaryKey(),
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    fromUserId: integer("from_user_id").references(() => users.id, { onDelete: "set null" }),
    toUserId: integer("to_user_id").references(() => users.id, { onDelete: "set null" }),
    content: text("content").notNull(),
    status: handoffStatus("status").notNull().default("pending"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("handoffs_task_idx").on(t.taskId),
    index("handoffs_to_user_idx").on(t.toUserId),
    uniqueIndex("handoffs_task_round_uq").on(t.taskId, t.round),
    uniqueIndex("handoffs_task_pending_uq").on(t.taskId).where(sql`${t.status} = 'pending'`),
  ],
);

export const attachments = pgTable(
  "attachments",
  {
    id: serial("id").primaryKey(),
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "cascade" }),
    docId: integer("doc_id").references((): AnyPgColumn => docs.id, { onDelete: "cascade" }),
    commentId: integer("comment_id").references(() => comments.id, { onDelete: "cascade" }),
    uploaderId: integer("uploader_id").references(() => users.id, { onDelete: "set null" }),
    filename: varchar("filename", { length: 255 }).notNull(),
    storageKey: text("storage_key").notNull(),
    mimeType: varchar("mime_type", { length: 120 }),
    size: integer("size").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("attachments_task_idx").on(t.taskId), index("attachments_doc_idx").on(t.docId)],
);

export const weeklyReports = pgTable(
  "weekly_reports",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStart: date("week_start").notNull(),
    content: text("content").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("weekly_reports_uq").on(t.projectId, t.userId, t.weekStart)],
);

// ── Activity ────────────────────────────────────────────────────────────────

export type FieldChange = { field: string; from: unknown; to: unknown };

export const changeLogs = pgTable(
  "change_logs",
  {
    id: serial("id").primaryKey(),
    entityType: entityType("entity_type").notNull(),
    entityId: integer("entity_id").notNull(),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
    actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: varchar("action", { length: 40 }).notNull(),
    changes: jsonb("changes").$type<FieldChange[]>().notNull().default([]),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    viaAgent: boolean("via_agent").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("change_logs_entity_idx").on(t.entityType, t.entityId),
    index("change_logs_project_idx").on(t.projectId, t.createdAt),
    index("change_logs_actor_idx").on(t.actorId),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
    type: varchar("type", { length: 60 }).notNull(),
    entityType: entityType("entity_type"),
    entityId: integer("entity_id"),
    data: jsonb("data").$type<Record<string, unknown>>(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.readAt)],
);

/** 留言 — direct messages between users. */
export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    fromUserId: integer("from_user_id").references(() => users.id, { onDelete: "set null" }),
    toUserId: integer("to_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_to_idx").on(t.toUserId, t.readAt)],
);

// ── Knowledge base ──────────────────────────────────────────────────────────

export const docs = pgTable(
  "docs",
  {
    id: serial("id").primaryKey(),
    parentId: integer("parent_id"),
    scope: docScope("scope").notNull().default("org"),
    departmentId: integer("department_id").references(() => departments.id, { onDelete: "cascade" }),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 300 }).notNull(),
    docNo: varchar("doc_no", { length: 80 }),
    docType: varchar("doc_type", { length: 32 }).$type<DocType>(),
    discipline: varchar("discipline", { length: 32 }),
    revision: varchar("revision", { length: 24 }),
    docStatus: varchar("doc_status", { length: 24 }).$type<DocStatus>().notNull().default("effective"),
    supersededByDocId: integer("superseded_by_doc_id").references((): AnyPgColumn => docs.id, {
      onDelete: "set null",
    }),
    sourceParty: varchar("source_party", { length: 120 }),
    effectiveDate: date("effective_date"),
    pinnedForAi: boolean("pinned_for_ai").notNull().default(false),
    aiPolicy: varchar("ai_policy", { length: 24 }).$type<DocAiPolicy>().notNull().default("editable"),
    /** Tiptap JSON document. */
    content: jsonb("content"),
    contentText: text("content_text"),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    updatedById: integer("updated_by_id").references(() => users.id, { onDelete: "set null" }),
    idempotencyKey: varchar("idempotency_key", { length: 128 }),
    sortOrder: integer("sort_order").notNull().default(0),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("docs_parent_idx").on(t.parentId),
    index("docs_scope_idx").on(t.scope, t.departmentId, t.projectId),
    index("docs_project_type_status_idx").on(t.projectId, t.docType, t.docStatus),
    index("docs_pinned_ai_idx").on(t.pinnedForAi, t.docStatus),
    index("docs_doc_no_idx").on(t.docNo),
    uniqueIndex("docs_scope_idem_uq")
      .on(t.scope, sql`COALESCE(${t.projectId}, 0)`, sql`COALESCE(${t.departmentId}, 0)`, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null and ${t.deletedAt} is null`),
    index("docs_title_trgm_idx").using("gin", t.title.op("gin_trgm_ops")),
    index("docs_content_text_trgm_idx").using("gin", t.contentText.op("gin_trgm_ops")),
    index("docs_doc_no_trgm_idx").using("gin", t.docNo.op("gin_trgm_ops")),
  ],
);

export const docRevisions = pgTable(
  "doc_revisions",
  {
    id: serial("id").primaryKey(),
    docId: integer("doc_id")
      .notNull()
      .references(() => docs.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    title: varchar("title", { length: 300 }).notNull(),
    content: jsonb("content"),
    contentText: text("content_text"),
    revision: varchar("revision", { length: 24 }),
    docStatus: varchar("doc_status", { length: 24 }).$type<DocStatus>(),
    changeNote: varchar("change_note", { length: 300 }),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    viaAgent: boolean("via_agent").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("doc_revisions_doc_version_idx").on(t.docId, t.versionNo)],
);

export const docFavorites = pgTable(
  "doc_favorites",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    docId: integer("doc_id")
      .notNull()
      .references(() => docs.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.docId] })],
);

export const docFollows = pgTable(
  "doc_follows",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    docId: integer("doc_id")
      .notNull()
      .references(() => docs.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.docId] })],
);

export const docVisits = pgTable(
  "doc_visits",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    docId: integer("doc_id")
      .notNull()
      .references(() => docs.id, { onDelete: "cascade" }),
    visitedAt: timestamp("visited_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.docId] }), index("doc_visits_recent_idx").on(t.userId, t.visitedAt)],
);

export const taskDocs = pgTable(
  "task_docs",
  {
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    docId: integer("doc_id")
      .notNull()
      .references(() => docs.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.docId] })],
);

export const docLinks = pgTable(
  "doc_links",
  {
    fromDocId: integer("from_doc_id")
      .notNull()
      .references(() => docs.id, { onDelete: "cascade" }),
    toDocId: integer("to_doc_id")
      .notNull()
      .references(() => docs.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.fromDocId, t.toDocId] }), index("doc_links_to_idx").on(t.toDocId)],
);

// ── Integrations ────────────────────────────────────────────────────────────

export const WEBHOOK_FORMATS = ["generic_json", "wecom_markdown", "feishu_card"] as const;
export type WebhookFormat = (typeof WEBHOOK_FORMATS)[number];

export const webhooks = pgTable(
  "webhooks",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    url: text("url").notNull(),
    secret: varchar("secret", { length: 128 }).notNull(),
    format: varchar("format", { length: 24 }).$type<WebhookFormat>().notNull().default("generic_json"),
    events: text("events").array().notNull().default(sql`'{}'::text[]`),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
    isActive: boolean("is_active").notNull().default(true),
    createdById: integer("created_by_id").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [check("webhooks_format_check", sql`${t.format} IN ('generic_json', 'wecom_markdown', 'feishu_card')`)],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: serial("id").primaryKey(),
    webhookId: integer("webhook_id")
      .notNull()
      .references(() => webhooks.id, { onDelete: "cascade" }),
    event: varchar("event", { length: 80 }).notNull(),
    payload: jsonb("payload").notNull(),
    attempt: integer("attempt").notNull().default(0),
    responseStatus: integer("response_status"),
    responseBody: text("response_body"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("webhook_deliveries_pending_idx").on(t.deliveredAt, t.nextAttemptAt)],
);

// ── Tier 2: AI Proposals & Saved Views ──────────────────────────────────────

export type ProposalDiffField = {
  field: string;
  before: unknown;
  after: unknown;
};

export type ProposalDiffPreview = {
  operation: string;
  targetLabel: string;
  summary: string;
  fields: ProposalDiffField[];
  resolvedRefs?: Record<string, string>;
};

export const aiProposals = pgTable(
  "ai_proposals",
  {
    id: serial("id").primaryKey(),
    batchId: varchar("batch_id", { length: 64 }).notNull(),
    batchTitle: varchar("batch_title", { length: 200 }),
    seq: integer("seq").notNull().default(0),
    tempId: varchar("temp_id", { length: 64 }),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
    proposerUserId: integer("proposer_user_id").references(() => users.id, { onDelete: "set null" }),
    operation: varchar("operation", { length: 32 }).notNull(),
    targetRef: varchar("target_ref", { length: 120 }),
    title: varchar("title", { length: 300 }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    diffPreview: jsonb("diff_preview").$type<ProposalDiffPreview>(),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    reviewNote: text("review_note"),
    reviewedById: integer("reviewed_by_id").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    resultRef: varchar("result_ref", { length: 120 }),
    errorMessage: text("error_message"),
    ...timestamps,
  },
  (t) => [
    index("ai_proposals_batch_idx").on(t.batchId, t.seq),
    index("ai_proposals_project_status_idx").on(t.projectId, t.status),
    index("ai_proposals_status_idx").on(t.status),
  ],
);

export type SavedViewConfig = {
  status?: string[];
  assignee?: number | "me" | "unassigned";
  priority?: string[];
  type?: string[];
  discipline?: string[];
  milestoneId?: number | null;
  waitingOnly?: boolean;
  overdueOnly?: boolean;
  dueThisWeek?: boolean;
  externalPartyId?: number | null;
  search?: string;
  sortBy?: "updated_at" | "due_date" | "priority" | "created_at" | "waiting_since" | "number";
  sortDir?: "asc" | "desc";
  groupBy?: "none" | "status" | "assignee" | "priority" | "discipline" | "milestone" | "external_party";
  columns?: string[];
};

export const savedViews = pgTable(
  "saved_views",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    isShared: boolean("is_shared").notNull().default(false),
    viewType: varchar("view_type", { length: 20 }).notNull().default("list"),
    config: jsonb("config").$type<SavedViewConfig>().notNull().default({}),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index("saved_views_project_idx").on(t.projectId),
    index("saved_views_owner_idx").on(t.ownerId),
  ],
);

// ── Tier 3: Task Templates ──────────────────────────────────────────────────

export type TaskTemplateItem = {
  tempId: string;
  parentTempId?: string | null;
  title: string;
  description?: string | null;
  discipline?: string | null;
  typeKey?: string | null;
  priorityKey?: string | null;
  startOffsetDays?: number | null;
  dueOffsetDays?: number | null;
  estimateHours?: number | null;
  completionCriteria?: string | null;
  waitingOn?: string | null;
};

export type TaskTemplateRecurrence = {
  enabled: boolean;
  frequency: "daily" | "weekly" | "monthly";
  interval?: number;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  nextRunDate: string;
  lastRunAt?: string | null;
  projectId?: number | null;
  assigneeId?: number | null;
};

export const taskTemplates = pgTable(
  "task_templates",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 160 }).notNull(),
    description: text("description"),
    discipline: varchar("discipline", { length: 32 }),
    items: jsonb("items").$type<TaskTemplateItem[]>().notNull().default([]),
    recurrence: jsonb("recurrence").$type<TaskTemplateRecurrence | null>(),
    createdById: integer("created_by_id").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("task_templates_project_idx").on(t.projectId)],
);

// ── Relations ───────────────────────────────────────────────────────────────

export const usersRelations = relations(users, ({ one }) => ({
  department: one(departments, { fields: [users.departmentId], references: [departments.id] }),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(users, { fields: [projects.ownerId], references: [users.id] }),
  members: many(projectMembers),
}));

export const projectMembersRelations = relations(projectMembers, ({ one }) => ({
  project: one(projects, { fields: [projectMembers.projectId], references: [projects.id] }),
  user: one(users, { fields: [projectMembers.userId], references: [users.id] }),
}));

export type User = typeof users.$inferSelect;
export type Discipline = typeof disciplines.$inferSelect;
export type Department = typeof departments.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type TaskStatus = typeof taskStatuses.$inferSelect;
export type TaskType = typeof taskTypes.$inferSelect;
export type TaskPriority = typeof taskPriorities.$inferSelect;
export type Comment = typeof comments.$inferSelect;
export type ChangeLog = typeof changeLogs.$inferSelect;
export type ExternalParty = typeof externalParties.$inferSelect;
export type AiProposal = typeof aiProposals.$inferSelect;
export type SavedView = typeof savedViews.$inferSelect;
export type TaskTemplate = typeof taskTemplates.$inferSelect;
