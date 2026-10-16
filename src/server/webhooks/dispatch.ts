// Imported by instrumentation.ts, so this module must not import "server-only".
import { createHmac, randomUUID } from "node:crypto";
import { and, arrayContains, asc, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import type { FieldChange } from "@/db/schema";

const D = schema.webhookDeliveries;
const W = schema.webhooks;

export const MAX_ATTEMPTS = 6;
/** Delay before attempt N+1, indexed by the number of attempts made so far. */
const BACKOFF_MS = [0, 30_000, 120_000, 600_000, 3_600_000, 21_600_000];
const TIMEOUT_MS = 10_000;
const RETENTION_DAYS = 30;

export type WebhookPayload = {
  id: string;
  event: string;
  occurredAt: string;
  viaAgent: boolean;
  actor: { id: number; username: string; displayName: string } | null;
  project: { id: number; key: string; name: string } | null;
  entity: { type: string; id: number; key?: string; title?: string };
  changes: FieldChange[];
  meta: Record<string, unknown> | null;
};

type ChangeEntry = {
  entityType: string;
  entityId: number;
  projectId: number | null;
  action: string;
  changes: FieldChange[];
  meta?: Record<string, unknown>;
  actor: { id: number; username: string; displayName: string };
  viaAgent: boolean;
};

/**
 * Queues deliveries for every active webhook subscribed to `${entityType}.${action}`.
 * Runs inside the caller's transaction so events only go out for committed changes.
 */
export async function enqueueWebhookEvent(tx: typeof db | Tx, entry: ChangeEntry) {
  const event = `${entry.entityType}.${entry.action}`;
  const hooks = await tx
    .select({ id: W.id })
    .from(W)
    .where(
      and(
        eq(W.isActive, true),
        or(arrayContains(W.events, [event]), arrayContains(W.events, ["*"])),
        entry.projectId == null ? isNull(W.projectId) : or(isNull(W.projectId), eq(W.projectId, entry.projectId)),
      ),
    );
  if (!hooks.length) return;

  const [project] = entry.projectId
    ? await tx
        .select({ id: schema.projects.id, key: schema.projects.key, name: schema.projects.name })
        .from(schema.projects)
        .where(eq(schema.projects.id, entry.projectId))
    : [];
  const entity: WebhookPayload["entity"] = { type: entry.entityType, id: entry.entityId };
  if (entry.entityType === "task") {
    const [t] = await tx
      .select({ number: schema.tasks.number, title: schema.tasks.title })
      .from(schema.tasks)
      .where(eq(schema.tasks.id, entry.entityId));
    if (t && project) Object.assign(entity, { key: `${project.key}-${t.number}`, title: t.title });
  }
  const payload: WebhookPayload = {
    id: randomUUID(),
    event,
    occurredAt: new Date().toISOString(),
    viaAgent: entry.viaAgent,
    actor: entry.actor,
    project: project ?? null,
    entity,
    changes: entry.changes,
    meta: entry.meta ?? null,
  };
  await tx.insert(D).values(hooks.map((h) => ({ webhookId: h.id, event, payload, nextAttemptAt: new Date() })));
  kick();
}

let kickTimer: ReturnType<typeof setTimeout> | null = null;
/** Processes the queue shortly after a change, once the surrounding transaction has committed. */
function kick() {
  if (kickTimer) return;
  kickTimer = setTimeout(() => {
    kickTimer = null;
    processDueDeliveries().catch((err) => console.error("[webhooks] dispatch failed", err));
  }, 500);
}

export function sign(secret: string, timestamp: number, body: string) {
  return "sha256=" + createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** Sends one delivery attempt and records the outcome. */
export async function deliver(deliveryId: number) {
  const [row] = await db
    .select({ delivery: D, hook: W })
    .from(D)
    .innerJoin(W, eq(W.id, D.webhookId))
    .where(eq(D.id, deliveryId));
  if (!row) return null;
  const { delivery, hook } = row;
  const attempt = delivery.attempt + 1;
  if (!hook.isActive && delivery.event !== "ping") {
    await db.update(D).set({ nextAttemptAt: null, responseBody: "Webhook is disabled" }).where(eq(D.id, deliveryId));
    return null;
  }

  const body = JSON.stringify({ ...(delivery.payload as object), deliveryId });
  const timestamp = Math.floor(Date.now() / 1000);
  let status: number | null = null;
  let responseBody: string;
  try {
    const res = await fetch(hook.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "Vertex-Webhook/1.0",
        "x-vertex-event": delivery.event,
        "x-vertex-delivery": String(deliveryId),
        "x-vertex-timestamp": String(timestamp),
        "x-vertex-signature": sign(hook.secret, timestamp, body),
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "manual",
    });
    status = res.status;
    responseBody = (await res.text().catch(() => "")).slice(0, 2000);
  } catch (err) {
    responseBody = err instanceof Error ? (err.name === "TimeoutError" ? `Timed out after ${TIMEOUT_MS / 1000}s` : err.message) : String(err);
  }

  const success = status != null && status >= 200 && status < 300;
  const retry = !success && attempt < MAX_ATTEMPTS && delivery.event !== "ping";
  await db
    .update(D)
    .set({
      attempt,
      responseStatus: status,
      responseBody,
      deliveredAt: success ? new Date() : null,
      nextAttemptAt: retry ? new Date(Date.now() + BACKOFF_MS[attempt]) : null,
    })
    .where(eq(D.id, deliveryId));
  return { success, status, responseBody, attempt };
}

let running = false;

export async function processDueDeliveries(batch = 20) {
  if (running) return;
  running = true;
  try {
    for (;;) {
      // Claim due rows with a short lease so parallel instances never double-send.
      const ids = await db.transaction(async (tx) => {
        const rows = await tx
          .select({ id: D.id })
          .from(D)
          .where(and(isNull(D.deliveredAt), lte(D.nextAttemptAt, new Date())))
          .orderBy(asc(D.nextAttemptAt))
          .limit(batch)
          .for("update", { skipLocked: true });
        if (!rows.length) return [];
        const claimed = rows.map((r) => r.id);
        await tx
          .update(D)
          .set({ nextAttemptAt: new Date(Date.now() + 2 * TIMEOUT_MS + 60_000) })
          .where(inArray(D.id, claimed));
        return claimed;
      });
      if (!ids.length) break;
      await Promise.all(ids.map((id) => deliver(id).catch((err) => console.error("[webhooks] delivery", id, err))));
      if (ids.length < batch) break;
    }
  } finally {
    running = false;
  }
}

async function prune() {
  await db.delete(D).where(lt(D.createdAt, sql`now() - make_interval(days => ${RETENTION_DAYS})`));
}

const g = globalThis as unknown as { vertexWebhookWorker?: ReturnType<typeof setInterval> };

/** Polls for due deliveries (retries and anything queued by another instance). */
export function startWebhookWorker(intervalMs = 5000) {
  if (g.vertexWebhookWorker) return;
  let ticks = 0;
  g.vertexWebhookWorker = setInterval(() => {
    processDueDeliveries().catch((err) => console.error("[webhooks] worker", err));
    if (ticks++ % 720 === 0) prune().catch(() => undefined);
  }, intervalMs);
  g.vertexWebhookWorker.unref?.();
}
