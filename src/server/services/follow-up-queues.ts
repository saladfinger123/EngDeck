import "server-only";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { computeWaitingDays, computeWaitingSlaLevel, type WaitingSlaLevel } from "../webhooks/daily-digest";
import { isoDate } from "./common";
import { visibleProjectIds } from "./projects";
import { baseQuery, toDTO, type TaskDTO } from "./tasks";

const T = schema.tasks;
const S = schema.taskStatuses;
const CLOSED = ["done", "cancelled"] as const;

export type WaitingTaskDTO = TaskDTO & {
  waitingDays: number;
  waitingSlaLevel: WaitingSlaLevel;
};

export async function getFollowUpAndWaitingQueues(actor: Actor, limit = 8) {
  const visible = await visibleProjectIds(actor);
  if (visible && visible.length === 0) {
    return {
      followUpDueCount: 0,
      waitingCount: 0,
      waitingSlaSummary: { normal: 0, warn: 0, escalate: 0 },
      followUpQueue: [] as TaskDTO[],
      waitingQueue: [] as WaitingTaskDTO[],
    };
  }

  const me = actor.user.id;
  const today = isoDate();
  const baseScope = and(
    isNull(T.deletedAt),
    eq(schema.projects.status, "active"),
    notInArray(S.category, [...CLOSED]),
    or(eq(T.assigneeId, me), eq(T.reviewerId, me), eq(T.creatorId, me)),
    visible ? inArray(T.projectId, visible) : undefined,
  );

  const followUpWhere = and(baseScope, isNotNull(T.nextFollowUpDate), lte(T.nextFollowUpDate, today));
  const waitingWhere = and(
    baseScope,
    or(
      isNotNull(T.externalPartyId),
      sql`(${T.waitingOn} is not null and trim(${T.waitingOn}) <> '')`,
      isNotNull(T.waitingSince),
    ),
  );

  const slaOrder = sql`case
    when ${T.waitingSince} is not null and (${today}::date - ${T.waitingSince}) >= ${schema.projects.waitingEscalateDays} then 0
    when ${T.waitingSince} is not null and (${today}::date - ${T.waitingSince}) >= ${schema.projects.waitingWarnDays} then 1
    else 2
  end asc`;

  const countFrom = () =>
    db
      .select({ total: count() })
      .from(T)
      .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
      .innerJoin(S, eq(S.id, T.statusId));

  const [followUpRows, [followUpTotal], waitingRows, [waitingSlaRow]] = await Promise.all([
    baseQuery()
      .where(followUpWhere)
      .orderBy(asc(T.nextFollowUpDate), sql`${schema.taskPriorities.level} desc nulls last`, desc(T.updatedAt))
      .limit(limit),
    countFrom().where(followUpWhere),
    baseQuery()
      .where(waitingWhere)
      .orderBy(slaOrder, sql`${T.waitingSince} asc nulls last`, sql`${schema.taskPriorities.level} desc nulls last`, desc(T.updatedAt))
      .limit(limit),
    db
      .select({
        total: count(),
        warn: sql<number>`count(*) filter (where ${T.waitingSince} is not null and (${today}::date - ${T.waitingSince}) >= ${schema.projects.waitingWarnDays} and (${today}::date - ${T.waitingSince}) < ${schema.projects.waitingEscalateDays})::int`,
        escalate: sql<number>`count(*) filter (where ${T.waitingSince} is not null and (${today}::date - ${T.waitingSince}) >= ${schema.projects.waitingEscalateDays})::int`,
      })
      .from(T)
      .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
      .innerJoin(S, eq(S.id, T.statusId))
      .where(waitingWhere),
  ]);

  const waitingProjectIds = [...new Set(waitingRows.map((r) => r.project.id))];
  const projectThresholds = new Map<number, { warn: number; escalate: number }>();
  if (waitingProjectIds.length) {
    const pRows = await db
      .select({
        id: schema.projects.id,
        waitingWarnDays: schema.projects.waitingWarnDays,
        waitingEscalateDays: schema.projects.waitingEscalateDays,
      })
      .from(schema.projects)
      .where(inArray(schema.projects.id, waitingProjectIds));
    for (const p of pRows) {
      projectThresholds.set(p.id, { warn: p.waitingWarnDays, escalate: p.waitingEscalateDays });
    }
  }

  const waitingCount = Number(waitingSlaRow?.total ?? 0);
  const warnCount = Number(waitingSlaRow?.warn ?? 0);
  const escalateCount = Number(waitingSlaRow?.escalate ?? 0);
  const normalCount = Math.max(0, waitingCount - warnCount - escalateCount);

  return {
    followUpDueCount: Number(followUpTotal?.total ?? 0),
    waitingCount,
    waitingSlaSummary: { normal: normalCount, warn: warnCount, escalate: escalateCount },
    followUpQueue: followUpRows.map((r) => toDTO(r)),
    waitingQueue: waitingRows.map((r): WaitingTaskDTO => {
      const dto = toDTO(r);
      const t = projectThresholds.get(r.project.id);
      const waitingDays = computeWaitingDays(dto.waitingSince, today);
      const waitingSlaLevel = computeWaitingSlaLevel(waitingDays, t?.warn, t?.escalate);
      return { ...dto, waitingDays, waitingSlaLevel };
    }),
  };
}
