import "server-only";
import { and, asc, eq, ilike, inArray, isNotNull, isNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { DISCIPLINE_CODE_RE } from "@/lib/doc-engineering";
import { isProjectAllowedByScope } from "../api-key-scope";
import { isAdmin, type Actor } from "../auth";
import { conflict, forbidden, notFound } from "../errors";
import { computeWaitingDays, computeWaitingSlaLevel, type WaitingSlaLevel } from "../webhooks/daily-digest";
import { escapeLike, isoDate } from "./common";
import { assertValidDisciplineCode } from "./disciplines";
import { assertCanManage, assertCanView, visibleProjectIds } from "./projects";

const E = schema.externalParties;
const T = schema.tasks;
const S = schema.taskStatuses;
const CLOSED = ["done", "cancelled"] as const;

const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

export const listExternalPartiesQuery = z.object({
  projectId: z.coerce.number().int().positive().optional(),
  project: z.string().trim().min(1).max(40).optional(),
  includeGlobal: z
    .preprocess((v) => (v === "false" ? false : v === "true" ? true : v), z.boolean().default(true)),
  includeInactive: z
    .preprocess((v) => (v === "true" ? true : v === "false" ? false : v), z.boolean().default(false)),
  q: z.string().trim().max(120).optional(),
});

export const createExternalPartyInput = z.object({
  projectId: z.number().int().positive().nullish(),
  name: z.string().trim().min(1).max(120),
  shortCode: z.preprocess(emptyToNull, z.string().trim().max(40).nullish()),
  company: z.preprocess(emptyToNull, z.string().trim().max(160).nullish()),
  discipline: z.preprocess(emptyToNull, z.string().trim().toLowerCase().regex(DISCIPLINE_CODE_RE).nullish()),
  contactName: z.preprocess(emptyToNull, z.string().trim().max(120).nullish()),
  email: z.preprocess(emptyToNull, z.string().trim().email().max(255).nullish()),
  phone: z.preprocess(emptyToNull, z.string().trim().max(40).nullish()),
  notes: z.preprocess(emptyToNull, z.string().trim().max(2000).nullish()),
  isActive: z.boolean().default(true),
});

export const updateExternalPartyInput = createExternalPartyInput.omit({ projectId: true }).partial();

export const chaseListQuery = z.object({
  projectRef: z.union([z.string().trim().min(1).max(40), z.number().int().positive()]).optional(),
  externalParty: z.union([z.string().trim().min(1).max(120), z.number().int().positive()]).optional(),
  locale: z.enum(["zh-CN", "en"]).default("en"),
  minWaitingDays: z.coerce.number().int().min(0).max(3650).default(0),
});

export type ExternalPartyDTO = {
  id: number;
  projectId: number | null;
  projectKey: string | null;
  name: string;
  shortCode: string | null;
  company: string | null;
  discipline: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type ChaseListItem = {
  id: number;
  key: string;
  title: string;
  project: { id: number; key: string; name: string };
  discipline: string | null;
  status: string;
  priority: string | null;
  assignee: string | null;
  waitingSince: string | null;
  waitingDays: number;
  waitingSlaLevel: WaitingSlaLevel;
  waitingOn: string | null;
  nextAction: string | null;
  nextFollowUpDate: string | null;
  dueDate: string | null;
};

export type ChaseListGroup = {
  groupKey: string;
  externalParty: {
    id: number | null;
    name: string;
    shortCode: string | null;
    company: string | null;
    contactName: string | null;
    email: string | null;
    phone: string | null;
  };
  total: number;
  maxWaitingDays: number;
  slaSummary: { normal: number; warn: number; escalate: number };
  items: ChaseListItem[];
};

export type ChaseListResult = {
  generatedAt: string;
  today: string;
  locale: "zh-CN" | "en";
  totalTasks: number;
  slaSummary: { normal: number; warn: number; escalate: number };
  groups: ChaseListGroup[];
  markdown: string;
};

async function resolveProjectIdRef(projectId?: number, projectRef?: string | number): Promise<number | undefined> {
  if (projectId != null) return projectId;
  if (projectRef === undefined) return undefined;
  if (typeof projectRef === "number" || /^\d+$/.test(String(projectRef))) return Number(projectRef);
  const [p] = await db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(eq(schema.projects.key, String(projectRef).toUpperCase()));
  if (!p) throw notFound("Project");
  return p.id;
}

function toExternalPartyDTO(row: typeof E.$inferSelect, projectKey: string | null): ExternalPartyDTO {
  return {
    id: row.id,
    projectId: row.projectId ?? null,
    projectKey,
    name: row.name,
    shortCode: row.shortCode ?? null,
    company: row.company ?? null,
    discipline: row.discipline ?? null,
    contactName: row.contactName ?? null,
    email: row.email ?? null,
    phone: row.phone ?? null,
    notes: row.notes ?? null,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listExternalParties(
  actor: Actor,
  rawQuery: z.input<typeof listExternalPartiesQuery> = {},
): Promise<ExternalPartyDTO[]> {
  const query = listExternalPartiesQuery.parse(rawQuery);
  const projectId = await resolveProjectIdRef(query.projectId, query.project);

  const filters: SQL[] = [];
  if (!query.includeInactive) filters.push(eq(E.isActive, true));
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    filters.push(
      or(
        ilike(E.name, like),
        ilike(E.shortCode, like),
        ilike(E.company, like),
        ilike(E.contactName, like),
        ilike(E.email, like),
      )!,
    );
  }

  if (projectId != null) {
    await assertCanView(actor, projectId);
    filters.push(query.includeGlobal ? or(eq(E.projectId, projectId), isNull(E.projectId))! : eq(E.projectId, projectId));
  } else {
    const visible = await visibleProjectIds(actor);
    if (visible !== null) {
      if (visible.length === 0) {
        if (!query.includeGlobal) return [];
        filters.push(isNull(E.projectId));
      } else {
        filters.push(query.includeGlobal ? or(inArray(E.projectId, visible), isNull(E.projectId))! : inArray(E.projectId, visible));
      }
    } else if (!query.includeGlobal) {
      filters.push(isNotNull(E.projectId));
    }
  }

  const rows = await db
    .select({ party: E, projectKey: schema.projects.key })
    .from(E)
    .leftJoin(schema.projects, eq(schema.projects.id, E.projectId))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(sql`${E.projectId} is not null asc`, asc(E.name), asc(E.id));

  return rows.map((r) => toExternalPartyDTO(r.party, r.projectKey ?? null));
}

export async function getExternalParty(actor: Actor, id: number): Promise<ExternalPartyDTO> {
  const [row] = await db
    .select({ party: E, projectKey: schema.projects.key })
    .from(E)
    .leftJoin(schema.projects, eq(schema.projects.id, E.projectId))
    .where(eq(E.id, id));
  if (!row) throw notFound("External party");
  if (row.party.projectId != null) {
    await assertCanView(actor, row.party.projectId);
  }
  return toExternalPartyDTO(row.party, row.projectKey ?? null);
}

async function assertCanWriteExternalParty(actor: Actor, projectId: number | null) {
  if (projectId == null) {
    if (!isAdmin(actor)) {
      throw forbidden("Only global administrators can manage organization-wide external parties");
    }
    return;
  }
  if (!isProjectAllowedByScope(projectId, actor.apiKeyScope)) throw notFound("Project");
  await assertCanManage(actor, projectId);
  const [proj] = await db
    .select({ status: schema.projects.status })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  if (!proj) throw notFound("Project");
  if (proj.status === "archived") throw conflict("Archived projects are read-only");
}

export async function createExternalParty(
  actor: Actor,
  rawInput: z.input<typeof createExternalPartyInput>,
): Promise<ExternalPartyDTO> {
  const input = createExternalPartyInput.parse(rawInput);
  const projectId = input.projectId ?? null;
  await assertCanWriteExternalParty(actor, projectId);
  if (input.discipline) {
    await assertValidDisciplineCode(input.discipline, { requireActive: true });
  }
  const [row] = await db
    .insert(E)
    .values({
      projectId,
      name: input.name,
      shortCode: input.shortCode ?? null,
      company: input.company ?? null,
      discipline: input.discipline ?? null,
      contactName: input.contactName ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      notes: input.notes ?? null,
      isActive: input.isActive,
    })
    .returning();
  return getExternalParty(actor, row.id);
}

export async function updateExternalParty(
  actor: Actor,
  id: number,
  rawInput: z.input<typeof updateExternalPartyInput>,
): Promise<ExternalPartyDTO> {
  const input = updateExternalPartyInput.parse(rawInput);
  const [existing] = await db.select().from(E).where(eq(E.id, id));
  if (!existing) throw notFound("External party");
  await assertCanWriteExternalParty(actor, existing.projectId ?? null);
  if (input.discipline !== undefined && input.discipline !== null && input.discipline !== existing.discipline) {
    await assertValidDisciplineCode(input.discipline, { requireActive: true });
  }
  const patch: Partial<typeof E.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.shortCode !== undefined) patch.shortCode = input.shortCode ?? null;
  if (input.company !== undefined) patch.company = input.company ?? null;
  if (input.discipline !== undefined) patch.discipline = input.discipline ?? null;
  if (input.contactName !== undefined) patch.contactName = input.contactName ?? null;
  if (input.email !== undefined) patch.email = input.email ?? null;
  if (input.phone !== undefined) patch.phone = input.phone ?? null;
  if (input.notes !== undefined) patch.notes = input.notes ?? null;
  if (input.isActive !== undefined) patch.isActive = input.isActive;
  if (Object.keys(patch).length > 0) {
    await db.update(E).set(patch).where(eq(E.id, id));
  }
  return getExternalParty(actor, id);
}

export async function deleteExternalParty(actor: Actor, id: number): Promise<void> {
  const [existing] = await db.select().from(E).where(eq(E.id, id));
  if (!existing) throw notFound("External party");
  await assertCanWriteExternalParty(actor, existing.projectId ?? null);
  await db.delete(E).where(eq(E.id, id));
}

function mdCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "-";
  return String(value).replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ").trim() || "-";
}

function slaLabel(level: WaitingSlaLevel, locale: "zh-CN" | "en"): string {
  if (locale === "zh-CN") {
    return level === "escalate" ? "升级催办" : level === "warn" ? "预警" : "正常";
  }
  return level === "escalate" ? "Escalated" : level === "warn" ? "Warning" : "Normal";
}

export function formatChaseListMarkdown(
  groups: ChaseListGroup[],
  locale: "zh-CN" | "en",
  today: string,
): string {
  const zh = locale === "zh-CN";
  if (groups.length === 0) {
    return zh ? `## 外部催办清单（${today}）\n\n暂无待催办外部事项。` : `## External Chase List (${today})\n\nNo open external waiting items.`;
  }

  const lines: string[] = [
    zh ? `## 外部催办清单（${today}）` : `## External Chase List (${today})`,
    "",
  ];

  for (const g of groups) {
    const ep = g.externalParty;
    const metaParts: string[] = [];
    if (ep.shortCode) metaParts.push(ep.shortCode);
    if (ep.company) metaParts.push(ep.company);
    const titleSuffix = metaParts.length ? (zh ? `（${metaParts.join(" / ")}）` : ` (${metaParts.join(" / ")})`) : "";
    const contactParts = [ep.contactName, ep.email, ep.phone].filter(Boolean);
    const contactNote = contactParts.length
      ? (zh ? ` | 联系人：${contactParts.join(" / ")}` : ` | Contact: ${contactParts.join(" / ")}`)
      : "";
    lines.push(
      zh
        ? `### ${ep.name}${titleSuffix} — 共 ${g.total} 项（升级 ${g.slaSummary.escalate} / 预警 ${g.slaSummary.warn}）${contactNote}`
        : `### ${ep.name}${titleSuffix} — ${g.total} items (Escalated ${g.slaSummary.escalate} / Warning ${g.slaSummary.warn})${contactNote}`,
    );
    lines.push("");
    lines.push(
      zh
        ? "| 任务号 | 标题 | 项目 | 专业 | 等待起始 | 已等待(天) | 催办等级 | 下一步动作 | 下次催办 | 负责人 |"
        : "| Task | Title | Project | Discipline | Waiting Since | Waiting Days | SLA | Next Action | Follow-up Date | Assignee |",
    );
    lines.push("| --- | --- | --- | --- | --- | ---: | --- | --- | --- | --- |");
    for (const item of g.items) {
      lines.push(
        `| ${mdCell(item.key)} | ${mdCell(item.title)} | ${mdCell(item.project.key)} | ${mdCell(item.discipline)} | ${mdCell(item.waitingSince)} | ${item.waitingDays} | ${slaLabel(item.waitingSlaLevel, locale)} | ${mdCell(item.nextAction)} | ${mdCell(item.nextFollowUpDate)} | ${mdCell(item.assignee)} |`,
      );
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd();
}

const SLA_RANK: Record<WaitingSlaLevel, number> = { escalate: 0, warn: 1, normal: 2 };

export async function buildExternalChaseList(
  actor: Actor,
  rawQuery: z.input<typeof chaseListQuery> = {},
): Promise<ChaseListResult> {
  const query = chaseListQuery.parse(rawQuery);
  const projectId = await resolveProjectIdRef(undefined, query.projectRef);
  if (projectId != null) {
    await assertCanView(actor, projectId);
  }
  const visible = projectId != null ? [projectId] : await visibleProjectIds(actor);
  if (visible && visible.length === 0) {
    const today = isoDate();
    return {
      generatedAt: new Date().toISOString(),
      today,
      locale: query.locale,
      totalTasks: 0,
      slaSummary: { normal: 0, warn: 0, escalate: 0 },
      groups: [],
      markdown: formatChaseListMarkdown([], query.locale, today),
    };
  }

  const where: SQL[] = [
    isNull(T.deletedAt),
    notInArray(S.category, [...CLOSED]),
    or(
      isNotNull(T.externalPartyId),
      sql`(${T.waitingOn} is not null and trim(${T.waitingOn}) <> '')`,
      isNotNull(T.waitingSince),
    )!,
  ];

  if (projectId != null) {
    where.push(eq(T.projectId, projectId));
  } else {
    where.push(eq(schema.projects.status, "active"));
    if (visible) where.push(inArray(T.projectId, visible));
  }

  if (query.externalParty !== undefined) {
    const partyStr = String(query.externalParty).trim();
    if (/^\d+$/.test(partyStr)) {
      where.push(eq(T.externalPartyId, Number(partyStr)));
    } else {
      const like = `%${escapeLike(partyStr)}%`;
      where.push(
        or(
          ilike(T.waitingOn, like),
          ilike(E.name, like),
          ilike(E.shortCode, like),
          ilike(E.company, like),
        )!,
      );
    }
  }

  const rows = await db
    .select({
      id: T.id,
      number: T.number,
      title: T.title,
      discipline: T.discipline,
      waitingSince: T.waitingSince,
      waitingOn: T.waitingOn,
      nextAction: T.nextAction,
      nextFollowUpDate: T.nextFollowUpDate,
      dueDate: T.dueDate,
      projectId: schema.projects.id,
      projectKey: schema.projects.key,
      projectName: schema.projects.name,
      waitingWarnDays: schema.projects.waitingWarnDays,
      waitingEscalateDays: schema.projects.waitingEscalateDays,
      statusName: S.name,
      priorityName: schema.taskPriorities.name,
      assigneeName: schema.users.displayName,
      epId: E.id,
      epName: E.name,
      epShortCode: E.shortCode,
      epCompany: E.company,
      epContactName: E.contactName,
      epEmail: E.email,
      epPhone: E.phone,
    })
    .from(T)
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .innerJoin(S, eq(S.id, T.statusId))
    .leftJoin(schema.taskPriorities, eq(schema.taskPriorities.id, T.priorityId))
    .leftJoin(schema.users, eq(schema.users.id, T.assigneeId))
    .leftJoin(E, eq(E.id, T.externalPartyId))
    .where(and(...where));

  const today = isoDate();
  const groupMap = new Map<string, ChaseListGroup>();
  const overallSla = { normal: 0, warn: 0, escalate: 0 };

  for (const r of rows) {
    const waitingDays = computeWaitingDays(r.waitingSince, today);
    if (waitingDays < query.minWaitingDays) continue;
    const waitingSlaLevel = computeWaitingSlaLevel(waitingDays, r.waitingWarnDays, r.waitingEscalateDays);
    overallSla[waitingSlaLevel]++;

    const item: ChaseListItem = {
      id: r.id,
      key: `${r.projectKey}-${r.number}`,
      title: r.title,
      project: { id: r.projectId, key: r.projectKey, name: r.projectName },
      discipline: r.discipline ?? null,
      status: r.statusName,
      priority: r.priorityName ?? null,
      assignee: r.assigneeName ?? null,
      waitingSince: r.waitingSince ?? null,
      waitingDays,
      waitingSlaLevel,
      waitingOn: r.waitingOn ?? null,
      nextAction: r.nextAction ?? null,
      nextFollowUpDate: r.nextFollowUpDate ?? null,
      dueDate: r.dueDate ?? null,
    };

    const fallbackName = r.waitingOn?.trim() || (query.locale === "zh-CN" ? "未指定外部方" : "Unspecified External Party");
    const groupKey = r.epId != null ? `party:${r.epId}` : `label:${fallbackName.toLowerCase()}`;
    let group = groupMap.get(groupKey);
    if (!group) {
      group = {
        groupKey,
        externalParty: {
          id: r.epId ?? null,
          name: r.epName ?? fallbackName,
          shortCode: r.epShortCode ?? null,
          company: r.epCompany ?? null,
          contactName: r.epContactName ?? null,
          email: r.epEmail ?? null,
          phone: r.epPhone ?? null,
        },
        total: 0,
        maxWaitingDays: 0,
        slaSummary: { normal: 0, warn: 0, escalate: 0 },
        items: [],
      };
      groupMap.set(groupKey, group);
    }
    group.items.push(item);
    group.total++;
    if (waitingDays > group.maxWaitingDays) group.maxWaitingDays = waitingDays;
    group.slaSummary[waitingSlaLevel]++;
  }

  const groups = [...groupMap.values()];
  for (const g of groups) {
    g.items.sort((a, b) => {
      const rankDiff = SLA_RANK[a.waitingSlaLevel] - SLA_RANK[b.waitingSlaLevel];
      if (rankDiff !== 0) return rankDiff;
      if (b.waitingDays !== a.waitingDays) return b.waitingDays - a.waitingDays;
      return a.key.localeCompare(b.key);
    });
  }

  groups.sort((a, b) => {
    const aWorst = a.slaSummary.escalate > 0 ? 0 : a.slaSummary.warn > 0 ? 1 : 2;
    const bWorst = b.slaSummary.escalate > 0 ? 0 : b.slaSummary.warn > 0 ? 1 : 2;
    if (aWorst !== bWorst) return aWorst - bWorst;
    if (b.maxWaitingDays !== a.maxWaitingDays) return b.maxWaitingDays - a.maxWaitingDays;
    if (b.total !== a.total) return b.total - a.total;
    return a.externalParty.name.localeCompare(b.externalParty.name);
  });

  const totalTasks = groups.reduce((acc, g) => acc + g.total, 0);
  return {
    generatedAt: new Date().toISOString(),
    today,
    locale: query.locale,
    totalTasks,
    slaSummary: overallSla,
    groups,
    markdown: formatChaseListMarkdown(groups, query.locale, today),
  };
}
