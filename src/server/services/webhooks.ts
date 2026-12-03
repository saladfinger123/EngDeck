import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { and, count, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { WEBHOOK_FORMATS } from "@/db/schema";
import { isAdmin, type Actor } from "../auth";
import { forbidden, notFound, ApiError } from "../errors";
import { deliver, type WebhookPayload } from "../webhooks/dispatch";
import { isWebhookUrlSyntaxAllowed, resolveSafeWebhookAddress } from "../webhooks/url-guard";

const W = schema.webhooks;
const D = schema.webhookDeliveries;

function requireAdminActor(actor: Actor) {
  if (!isAdmin(actor)) throw forbidden("Administrator role required");
}

const newSecret = () => "whsec_" + randomBytes(24).toString("base64url");

function maskSecret(secret: string) {
  const suffix = secret.length >= 4 ? secret.slice(-4) : secret;
  return `whsec_${"•".repeat(12)}${suffix}`;
}

export async function listWebhooks(actor: Actor) {
  requireAdminActor(actor);
  const stats = db
    .select({
      webhookId: D.webhookId,
      total: count().as("total"),
      failed: sql<number>`count(*) filter (where ${D.deliveredAt} is null and ${D.nextAttemptAt} is null and ${D.attempt} > 0)`.as("failed"),
      lastAt: sql<Date | null>`max(${D.createdAt})`.as("last_at"),
    })
    .from(D)
    .where(sql`${D.createdAt} > now() - interval '7 days'`)
    .groupBy(D.webhookId)
    .as("st");
  const rows = await db
    .select({
      hook: W,
      project: { id: schema.projects.id, key: schema.projects.key, name: schema.projects.name },
      total: stats.total,
      failed: stats.failed,
      lastAt: stats.lastAt,
    })
    .from(W)
    .leftJoin(schema.projects, eq(schema.projects.id, W.projectId))
    .leftJoin(stats, eq(stats.webhookId, W.id))
    .orderBy(desc(W.createdAt));
  return rows.map((r) => {
    const { secret, ...hook } = r.hook;
    return {
      ...hook,
      secretMasked: maskSecret(secret),
      project: r.project,
      stats: { total: Number(r.total ?? 0), failed: Number(r.failed ?? 0), lastAt: r.lastAt ? new Date(r.lastAt) : null },
    };
  });
}

export type WebhookDTO = Awaited<ReturnType<typeof listWebhooks>>[number];

const eventName = z.string().regex(/^(\*|[a-z_]+\.[a-z_]+)$/, "Use entity.action or *");

const webhookBaseFields = {
  name: z.string().trim().min(1).max(120),
  url: z
    .string()
    .trim()
    .url()
    .refine((u) => /^https?:\/\//i.test(u), "Only http(s) URLs are supported")
    .refine(isWebhookUrlSyntaxAllowed, "This webhook URL host is not allowed"),
  events: z.array(eventName).min(1, "Select at least one event"),
  projectId: z.number().int().positive().nullish(),
};

export const webhookInput = z.object({
  ...webhookBaseFields,
  format: z.enum(WEBHOOK_FORMATS).default("generic_json"),
  isActive: z.boolean().default(true),
});

async function assertSafeWebhookUrl(url: string) {
  try {
    await resolveSafeWebhookAddress(url);
  } catch {
    throw new ApiError("validation_failed", "This webhook URL resolves to a disallowed private address");
  }
}

export async function getWebhook(actor: Actor, id: number): Promise<WebhookDTO> {
  requireAdminActor(actor);
  const stats = db
    .select({
      webhookId: D.webhookId,
      total: count().as("total"),
      failed: sql<number>`count(*) filter (where ${D.deliveredAt} is null and ${D.nextAttemptAt} is null and ${D.attempt} > 0)`.as("failed"),
      lastAt: sql<Date | null>`max(${D.createdAt})`.as("last_at"),
    })
    .from(D)
    .where(and(eq(D.webhookId, id), sql`${D.createdAt} > now() - interval '7 days'`))
    .groupBy(D.webhookId)
    .as("st");
  const [row] = await db
    .select({
      hook: W,
      project: { id: schema.projects.id, key: schema.projects.key, name: schema.projects.name },
      total: stats.total,
      failed: stats.failed,
      lastAt: stats.lastAt,
    })
    .from(W)
    .leftJoin(schema.projects, eq(schema.projects.id, W.projectId))
    .leftJoin(stats, eq(stats.webhookId, W.id))
    .where(eq(W.id, id));
  if (!row) throw notFound("Webhook");
  const { secret, ...hook } = row.hook;
  return {
    ...hook,
    secretMasked: maskSecret(secret),
    project: row.project,
    stats: {
      total: Number(row.total ?? 0),
      failed: Number(row.failed ?? 0),
      lastAt: row.lastAt ? new Date(row.lastAt) : null,
    },
  };
}

export type WebhookSecretDTO = WebhookDTO & { secret: string };

export async function createWebhook(actor: Actor, input: z.infer<typeof webhookInput>): Promise<WebhookSecretDTO> {
  requireAdminActor(actor);
  await assertSafeWebhookUrl(input.url);
  const secret = newSecret();
  const [row] = await db
    .insert(W)
    .values({ ...input, events: [...new Set(input.events)], secret, createdById: actor.user.id })
    .returning({ id: W.id });
  return { ...(await getWebhook(actor, row.id)), secret };
}

export const updateWebhookInput = z
  .object({
    ...webhookBaseFields,
    format: z.enum(WEBHOOK_FORMATS),
    isActive: z.boolean(),
  })
  .partial()
  .extend({ rotateSecret: z.boolean().optional() });

export async function updateWebhook(
  actor: Actor,
  id: number,
  input: z.infer<typeof updateWebhookInput>,
): Promise<WebhookDTO | WebhookSecretDTO> {
  requireAdminActor(actor);
  const { rotateSecret, ...rest } = input;
  if (rest.url) {
    await assertSafeWebhookUrl(rest.url);
  }
  const nextSecret = rotateSecret ? newSecret() : undefined;
  const [row] = await db
    .update(W)
    .set({
      ...rest,
      ...(rest.events && { events: [...new Set(rest.events)] }),
      ...(nextSecret && { secret: nextSecret }),
    })
    .where(eq(W.id, id))
    .returning({ id: W.id });
  if (!row) throw notFound("Webhook");
  const dto = await getWebhook(actor, id);
  return nextSecret ? { ...dto, secret: nextSecret } : dto;
}

export async function deleteWebhook(actor: Actor, id: number) {
  requireAdminActor(actor);
  const [row] = await db.delete(W).where(eq(W.id, id)).returning({ id: W.id });
  if (!row) throw notFound("Webhook");
}

export const deliveriesQuery = z.object({
  status: z.enum(["all", "delivered", "pending", "failed"]).default("all"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export async function listDeliveries(actor: Actor, webhookId: number, query: z.infer<typeof deliveriesQuery>) {
  requireAdminActor(actor);
  const where = [eq(D.webhookId, webhookId)];
  if (query.status === "delivered") where.push(isNotNull(D.deliveredAt));
  if (query.status === "pending") where.push(isNull(D.deliveredAt), isNotNull(D.nextAttemptAt));
  if (query.status === "failed") where.push(isNull(D.deliveredAt), isNull(D.nextAttemptAt), sql`${D.attempt} > 0`);
  const rows = await db
    .select()
    .from(D)
    .where(and(...where))
    .orderBy(desc(D.createdAt), desc(D.id))
    .limit(query.limit);
  return rows.map(toDeliveryDTO);
}

function toDeliveryDTO(d: typeof D.$inferSelect) {
  return {
    ...d,
    status: d.deliveredAt
      ? ("delivered" as const)
      : d.nextAttemptAt
        ? ("pending" as const)
        : d.attempt > 0
          ? ("failed" as const)
          : ("pending" as const),
  };
}

export type DeliveryDTO = ReturnType<typeof toDeliveryDTO>;

async function deliverNow(webhookId: number, event: string, payload: unknown) {
  const [row] = await db.insert(D).values({ webhookId, event, payload, nextAttemptAt: null }).returning({ id: D.id });
  await deliver(row.id);
  const [d] = await db.select().from(D).where(eq(D.id, row.id));
  return toDeliveryDTO(d);
}

/** Sends a signed `ping` event right away and returns the recorded delivery. */
export async function testWebhook(actor: Actor, id: number) {
  const hook = await getWebhook(actor, id);
  const payload: WebhookPayload = {
    id: randomUUID(),
    event: "ping",
    occurredAt: new Date().toISOString(),
    viaAgent: actor.viaApiKey,
    actor: { id: actor.user.id, username: actor.user.username, displayName: actor.user.displayName },
    project: hook.project,
    entity: { type: "webhook", id: hook.id },
    changes: [],
    meta: { message: "EngDeck webhook test" },
  };
  return deliverNow(id, "ping", payload);
}

/** Re-sends a past delivery as a new delivery entry. */
export async function redeliver(actor: Actor, deliveryId: number) {
  requireAdminActor(actor);
  const [row] = await db
    .select({ delivery: D, isActive: W.isActive })
    .from(D)
    .innerJoin(W, eq(W.id, D.webhookId))
    .where(eq(D.id, deliveryId));
  if (!row) throw notFound("Delivery");
  if (!row.isActive && row.delivery.event !== "ping") {
    throw new ApiError("conflict", "Cannot redeliver while webhook is disabled");
  }
  return deliverNow(row.delivery.webhookId, row.delivery.event, row.delivery.payload);
}
