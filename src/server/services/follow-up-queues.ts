import "server-only";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Actor } from "../auth";
import { isoDate } from "./common";
import { visibleProjectIds } from "./projects";
import { baseQuery, toDTO, type TaskDTO } from "./tasks";

const T = schema.tasks;
const S = schema.taskStatuses;
const CLOSED = ["done", "cancelled"] as const;

export async function getFollowUpAndWaitingQueues(actor: Actor, limit = 8) {
  const visible = await visibleProjectIds(actor);
  if (visible && visible.length === 0) {
    return {
      followUpDueCount: 0,
      waitingCount: 0,
      followUpQueue: [] as TaskDTO[],
      waitingQueue: [] as TaskDTO[],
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
    or(sql`(${T.waitingOn} is not null and trim(${T.waitingOn}) <> '')`, isNotNull(T.waitingSince)),
  );

  const countFrom = () =>
    db
      .select({ total: count() })
      .from(T)
      .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
      .innerJoin(S, eq(S.id, T.statusId));

  const [followUpRows, [followUpTotal], waitingRows, [waitingTotal]] = await Promise.all([
    baseQuery()
      .where(followUpWhere)
      .orderBy(asc(T.nextFollowUpDate), sql`${schema.taskPriorities.level} desc nulls last`, desc(T.updatedAt))
      .limit(limit),
    countFrom().where(followUpWhere),
    baseQuery()
      .where(waitingWhere)
      .orderBy(sql`${T.waitingSince} asc nulls last`, sql`${schema.taskPriorities.level} desc nulls last`, desc(T.updatedAt))
      .limit(limit),
    countFrom().where(waitingWhere),
  ]);

  return {
    followUpDueCount: Number(followUpTotal?.total ?? 0),
    waitingCount: Number(waitingTotal?.total ?? 0),
    followUpQueue: followUpRows.map((r) => toDTO(r)),
    waitingQueue: waitingRows.map((r) => toDTO(r)),
  };
}
