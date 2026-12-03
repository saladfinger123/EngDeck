// Imported by instrumentation.ts, so this module must not import "server-only".
import { randomUUID } from "node:crypto";
import { and, arrayContains, asc, count, desc, eq, isNotNull, isNull, lt, lte, notInArray, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { processDueDeliveries, type WebhookPayload } from "./dispatch";

const D = schema.webhookDeliveries;
const W = schema.webhooks;
const T = schema.tasks;
const S = schema.taskStatuses;
const DIGEST_EVENT = "task.daily_digest";
const CLOSED = ["done", "cancelled"] as const;

export type WaitingSlaLevel = "normal" | "warn" | "escalate";

export function computeWaitingDays(waitingSince: string | null | undefined, todayStr?: string): number {
  if (!waitingSince) return 0;
  const ref = todayStr ?? new Date().toISOString().slice(0, 10);
  const startMs = Date.parse(`${waitingSince}T00:00:00Z`);
  const endMs = Date.parse(`${ref}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 0;
  return Math.max(0, Math.floor((endMs - startMs) / 86_400_000));
}

export function computeWaitingSlaLevel(
  waitingDays: number,
  warnDays = 5,
  escalateDays = 10,
): WaitingSlaLevel {
  const warn = Math.max(1, warnDays);
  const escalate = Math.max(warn, escalateDays);
  if (waitingDays >= escalate) return "escalate";
  if (waitingDays >= warn) return "warn";
  return "normal";
}

type DigestItem = {
  id: number;
  key: string;
  title: string;
  project: { id: number; key: string; name: string };
  status: string;
  assignee: string | null;
  dueDate: string | null;
  nextFollowUpDate: string | null;
  waitingOn: string | null;
  waitingSince: string | null;
  waitingDays: number;
  waitingSlaLevel: WaitingSlaLevel;
};

type DigestSnapshot = {
  project: { id: number; key: string; name: string } | null;
  counts: {
    overdue: number;
    followUpDue: number;
    waiting: number;
    waitingWarn: number;
    waitingEscalate: number;
  };
  overdue: DigestItem[];
  followUpDue: DigestItem[];
  waiting: DigestItem[];
};

function getZonedClock(timeZone: string) {
  const now = new Date();
  const read = (tz: string) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return {
      dateStr: `${map.year}-${map.month}-${map.day}`,
      hour: Number(map.hour) % 24,
    };
  };
  try {
    return { tz: timeZone, ...read(timeZone) };
  } catch {
    return { tz: "Asia/Shanghai", ...read("Asia/Shanghai") };
  }
}

async function queryCategory(where: SQL, orderBy: SQL[], dateStr: string, limit = 10) {
  const rows = await db
    .select({
      id: T.id,
      number: T.number,
      title: T.title,
      dueDate: T.dueDate,
      nextFollowUpDate: T.nextFollowUpDate,
      waitingOn: T.waitingOn,
      waitingSince: T.waitingSince,
      projectId: schema.projects.id,
      projectKey: schema.projects.key,
      projectName: schema.projects.name,
      waitingWarnDays: schema.projects.waitingWarnDays,
      waitingEscalateDays: schema.projects.waitingEscalateDays,
      statusName: S.name,
      assigneeName: schema.users.displayName,
    })
    .from(T)
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .innerJoin(S, eq(S.id, T.statusId))
    .leftJoin(schema.users, eq(schema.users.id, T.assigneeId))
    .where(where)
    .orderBy(...orderBy)
    .limit(limit);

  const [{ total }] = await db
    .select({ total: count() })
    .from(T)
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .innerJoin(S, eq(S.id, T.statusId))
    .where(where);

  const items: DigestItem[] = rows.map((r) => {
    const waitingDays = computeWaitingDays(r.waitingSince, dateStr);
    const waitingSlaLevel = computeWaitingSlaLevel(waitingDays, r.waitingWarnDays, r.waitingEscalateDays);
    return {
      id: r.id,
      key: `${r.projectKey}-${r.number}`,
      title: r.title,
      project: { id: r.projectId, key: r.projectKey, name: r.projectName },
      status: r.statusName,
      assignee: r.assigneeName ?? null,
      dueDate: r.dueDate,
      nextFollowUpDate: r.nextFollowUpDate,
      waitingOn: r.waitingOn,
      waitingSince: r.waitingSince,
      waitingDays,
      waitingSlaLevel,
    };
  });

  return { total: Number(total ?? 0), items };
}

async function queryWaitingSlaCounts(where: SQL, dateStr: string) {
  const [row] = await db
    .select({
      warn: sql<number>`count(*) filter (where ${T.waitingSince} is not null and (${dateStr}::date - ${T.waitingSince}) >= ${schema.projects.waitingWarnDays} and (${dateStr}::date - ${T.waitingSince}) < ${schema.projects.waitingEscalateDays})::int`,
      escalate: sql<number>`count(*) filter (where ${T.waitingSince} is not null and (${dateStr}::date - ${T.waitingSince}) >= ${schema.projects.waitingEscalateDays})::int`,
    })
    .from(T)
    .innerJoin(schema.projects, eq(schema.projects.id, T.projectId))
    .innerJoin(S, eq(S.id, T.statusId))
    .where(where);
  return {
    waitingWarn: Number(row?.warn ?? 0),
    waitingEscalate: Number(row?.escalate ?? 0),
  };
}

async function buildDigestSnapshot(projectId: number | null, dateStr: string): Promise<DigestSnapshot> {
  const [project] = projectId != null
    ? await db
        .select({ id: schema.projects.id, key: schema.projects.key, name: schema.projects.name })
        .from(schema.projects)
        .where(eq(schema.projects.id, projectId))
    : [];

  const baseWhere = and(
    isNull(T.deletedAt),
    eq(schema.projects.status, "active"),
    notInArray(S.category, [...CLOSED]),
    projectId != null ? eq(T.projectId, projectId) : undefined,
  );

  const overdueWhere = and(baseWhere, isNotNull(T.dueDate), lt(T.dueDate, dateStr))!;
  const followUpWhere = and(baseWhere, isNotNull(T.nextFollowUpDate), lte(T.nextFollowUpDate, dateStr))!;
  const waitingWhere = and(
    baseWhere,
    or(
      isNotNull(T.externalPartyId),
      sql`(${T.waitingOn} is not null and trim(${T.waitingOn}) <> '')`,
      isNotNull(T.waitingSince),
    ),
  )!;

  const slaOrder = sql`case
    when ${T.waitingSince} is not null and (${dateStr}::date - ${T.waitingSince}) >= ${schema.projects.waitingEscalateDays} then 0
    when ${T.waitingSince} is not null and (${dateStr}::date - ${T.waitingSince}) >= ${schema.projects.waitingWarnDays} then 1
    else 2
  end asc`;

  const [overdue, followUpDue, waiting, slaCounts] = await Promise.all([
    queryCategory(overdueWhere, [asc(T.dueDate), desc(T.updatedAt)], dateStr),
    queryCategory(followUpWhere, [asc(T.nextFollowUpDate), desc(T.updatedAt)], dateStr),
    queryCategory(waitingWhere, [slaOrder, sql`${T.waitingSince} asc nulls last`, desc(T.updatedAt)], dateStr),
    queryWaitingSlaCounts(waitingWhere, dateStr),
  ]);

  return {
    project: project ?? null,
    counts: {
      overdue: overdue.total,
      followUpDue: followUpDue.total,
      waiting: waiting.total,
      waitingWarn: slaCounts.waitingWarn,
      waitingEscalate: slaCounts.waitingEscalate,
    },
    overdue: overdue.items,
    followUpDue: followUpDue.items,
    waiting: waiting.items,
  };
}

let running = false;

export async function runDailyDigestTick() {
  if (running) return;
  running = true;
  try {
    const { tz, dateStr, hour } = getZonedClock(process.env.TZ || "Asia/Shanghai");
    const rawDigestHour = process.env.DIGEST_HOUR?.trim();
    const digestHour = rawDigestHour ? Number(rawDigestHour) : 9;
    if (!Number.isFinite(digestHour) || hour < digestHour) return;

    const inserted = await db.transaction(async (tx) => {
      const [lock] = await tx.execute<{ locked: boolean }>(sql`select pg_try_advisory_xact_lock(724918201) as locked`);
      if (!lock?.locked) return false;

      const hooks = await tx
        .select({ id: W.id, projectId: W.projectId })
        .from(W)
        .where(and(eq(W.isActive, true), or(arrayContains(W.events, [DIGEST_EVENT]), arrayContains(W.events, ["*"]))));
      if (!hooks.length) return false;

      const cache = new Map<number | null, DigestSnapshot>();
      let didInsert = false;

      for (const hook of hooks) {
        const [existing] = await tx
          .select({ id: D.id })
          .from(D)
          .where(
            and(
              eq(D.webhookId, hook.id),
              eq(D.event, DIGEST_EVENT),
              sql`(${D.createdAt} AT TIME ZONE ${tz})::date = ${dateStr}::date`,
            ),
          )
          .limit(1);
        if (existing) continue;

        const scopeKey = hook.projectId ?? null;
        let snapshot = cache.get(scopeKey);
        if (!snapshot) {
          snapshot = await buildDigestSnapshot(scopeKey, dateStr);
          cache.set(scopeKey, snapshot);
        }

        const payload: WebhookPayload = {
          id: randomUUID(),
          event: DIGEST_EVENT,
          occurredAt: new Date().toISOString(),
          viaAgent: false,
          actor: null,
          project: snapshot.project,
          entity: { type: "task", id: scopeKey ?? 0, title: `Daily digest (${dateStr})` },
          changes: [],
          meta: {
            date: dateStr,
            timeZone: tz,
            counts: snapshot.counts,
            overdue: snapshot.overdue,
            followUpDue: snapshot.followUpDue,
            waiting: snapshot.waiting,
          },
        };

        await tx.insert(D).values({
          webhookId: hook.id,
          event: DIGEST_EVENT,
          payload,
          nextAttemptAt: new Date(),
        });
        didInsert = true;
      }
      return didInsert;
    });

    if (inserted) {
      await processDueDeliveries();
    }
  } finally {
    running = false;
  }
}

const g = globalThis as unknown as { engdeckDailyDigestWorker?: ReturnType<typeof setInterval> };

/** Periodically dispatches at most one daily digest webhook delivery per subscribed endpoint per day. */
export function startDailyDigestWorker(intervalMs = 15 * 60_000) {
  if (g.engdeckDailyDigestWorker) return;
  const bootTimer = setTimeout(() => {
    runDailyDigestTick().catch((err) => console.error("[webhooks] daily digest", err));
  }, 30_000);
  bootTimer.unref?.();
  g.engdeckDailyDigestWorker = setInterval(() => {
    runDailyDigestTick().catch((err) => console.error("[webhooks] daily digest", err));
  }, intervalMs);
  g.engdeckDailyDigestWorker.unref?.();
}
