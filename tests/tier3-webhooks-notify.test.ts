import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { register } from "node:module";
import { before, describe, it } from "node:test";
import type * as EventsMod from "../src/lib/webhook-events";
import type * as FormattersMod from "../src/server/webhooks/formatters";
import type * as DispatchMod from "../src/server/webhooks/dispatch";
import type * as WebhooksSvcMod from "../src/server/services/webhooks";
import type * as NotificationsMod from "../src/server/services/notifications";
import type * as UsersMod from "../src/server/services/users";
import type * as SchemaMod from "../src/db/schema";

const stub = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;

const loaderSource = `
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const stub = (code) => "data:text/javascript," + encodeURIComponent(code);
const EMPTY = stub("export default {};");
const REACT = stub("export const cache = (fn) => fn; export default {};");
const NEXT_CACHE = stub("export const unstable_cache = (fn) => fn; export const revalidateTag = () => {}; export const revalidatePath = () => {};");
const NEXT_SERVER = stub("export function cookies() {} export function headers() {} export class NextResponse { static json(b, i) { return new Response(JSON.stringify(b), { status: (i && i.status) || 200 }); } }");
const DRIZZLE = stub(\`
function deep() { return new Proxy(function () {}, { get: () => deep(), apply: () => deep() }); }
export const eq = () => ({});
export const and = () => ({});
export const or = () => ({});
export const asc = () => ({});
export const desc = () => ({});
export const isNull = () => ({});
export const isNotNull = () => ({});
export const inArray = () => ({});
export const notInArray = () => ({});
export const ilike = () => ({});
export const ne = () => ({});
export const gt = () => ({});
export const gte = () => ({});
export const lt = () => ({});
export const lte = () => ({});
export const count = () => ({});
export const arrayContains = () => ({});
export const relations = () => ({});
export const alias = () => deep();
export function sql() { return { as() { return this; } }; }
sql.raw = () => ({});
sql.join = () => ({});
export const pgEnum = () => { const fn = () => deep(); fn.enumValues = []; return fn; };
export const pgTable = (_n, cols) => cols || {};
export const boolean = () => deep();
export const check = () => deep();
export const date = () => deep();
export const index = () => deep();
export const integer = () => deep();
export const jsonb = () => deep();
export const numeric = () => deep();
export const primaryKey = () => deep();
export const serial = () => deep();
export const smallint = () => deep();
export const text = () => deep();
export const timestamp = () => deep();
export const uniqueIndex = () => deep();
export const varchar = () => deep();
\`);
const DB = stub(\`
import * as schemaMod from "@/db/schema";
function deep() { return new Proxy(function () {}, { get: () => deep(), apply: () => deep() }); }
export const schema = new Proxy({
  ...schemaMod,
  entityType: { enumValues: ["task", "doc", "project"] },
}, {
  get(target, prop) { return prop in target ? target[prop] : deep(); },
});
export const db = deep();
\`);

function resolveTsFile(absBase) {
  if (fs.existsSync(absBase) && fs.statSync(absBase).isFile()) return pathToFileURL(absBase).href;
  if (fs.existsSync(absBase + ".ts")) return pathToFileURL(absBase + ".ts").href;
  if (fs.existsSync(path.join(absBase, "index.ts"))) return pathToFileURL(path.join(absBase, "index.ts")).href;
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") return { url: EMPTY, shortCircuit: true };
  if (specifier === "react") return { url: REACT, shortCircuit: true };
  if (specifier === "next/cache") return { url: NEXT_CACHE, shortCircuit: true };
  if (specifier === "next/server" || specifier === "next/headers" || specifier === "next/navigation") return { url: NEXT_SERVER, shortCircuit: true };
  if (specifier === "drizzle-orm" || specifier === "drizzle-orm/pg-core") return { url: DRIZZLE, shortCircuit: true };
  if (specifier === "@/db") return { url: DB, shortCircuit: true };
  if (specifier.startsWith("@/")) {
    const resolved = resolveTsFile(path.join(root, "src", specifier.slice(2)));
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL && context.parentURL.startsWith("file:")) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname);
    const resolved = resolveTsFile(path.resolve(parentDir, specifier));
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;

register(stub(loaderSource));

let eventsMod: typeof EventsMod;
let formattersMod: typeof FormattersMod;
let dispatchMod: typeof DispatchMod;
let webhooksSvcMod: typeof WebhooksSvcMod;
let notificationsMod: typeof NotificationsMod;
let usersMod: typeof UsersMod;
let schemaMod: typeof SchemaMod;

before(async () => {
  eventsMod = await import("../src/lib/webhook-events");
  formattersMod = await import("../src/server/webhooks/formatters");
  dispatchMod = await import("../src/server/webhooks/dispatch");
  webhooksSvcMod = await import("../src/server/services/webhooks");
  notificationsMod = await import("../src/server/services/notifications");
  usersMod = await import("../src/server/services/users");
  schemaMod = await import("../src/db/schema");
});

describe("Tier 3 Webhooks & Notification Preferences", () => {
  it("exposes all expanded Tier 3 events in WEBHOOK_EVENT_GROUPS and KNOWN_WEBHOOK_EVENTS", () => {
    const expected = [
      "task.follow_up_added",
      "task.closure_recorded",
      "task.daily_digest",
      "handoff.created",
      "handoff.responded",
      "doc.created",
      "doc.updated",
      "doc.deleted",
      "doc.restored",
      "proposal.created",
      "proposal.applied",
    ];
    for (const evt of expected) {
      assert.ok(eventsMod.KNOWN_WEBHOOK_EVENTS.includes(evt), `missing event ${evt}`);
    }
    const groups = Object.fromEntries(eventsMod.WEBHOOK_EVENT_GROUPS.map((g) => [g.group, g.events]));
    assert.deepEqual(groups.handoff, ["handoff.created", "handoff.responded"]);
    assert.deepEqual(groups.doc, ["doc.created", "doc.updated", "doc.deleted", "doc.restored"]);
    assert.deepEqual(groups.proposal, ["proposal.created", "proposal.applied"]);
  });

  it("restricts WEBHOOK_FORMATS and Zod validation strictly to generic_json, wecom_markdown, feishu_card", () => {
    assert.deepEqual(schemaMod.WEBHOOK_FORMATS, ["generic_json", "wecom_markdown", "feishu_card"]);

    const base = {
      name: "Project Bot",
      url: "https://example.com/hook",
      events: ["task.created"],
    };
    assert.equal(webhooksSvcMod.webhookInput.parse(base).format, "generic_json");
    assert.equal(webhooksSvcMod.webhookInput.parse({ ...base, format: "wecom_markdown" }).format, "wecom_markdown");
    assert.equal(webhooksSvcMod.webhookInput.parse({ ...base, format: "feishu_card" }).format, "feishu_card");

    for (const unsupported of ["slack_blocks", "slack", "smtp", "email"]) {
      assert.throws(() => webhooksSvcMod.webhookInput.parse({ ...base, format: unsupported }));
      assert.throws(() => webhooksSvcMod.updateWebhookInput.parse({ format: unsupported }));
    }

    // Partial PATCH without format/isActive must not reset them to defaults.
    const partial = webhooksSvcMod.updateWebhookInput.parse({ name: "Renamed" });
    assert.equal(partial.format, undefined);
    assert.equal(partial.isActive, undefined);
  });

  it("formats regular events across generic_json, wecom_markdown, and feishu_card with viaAgent & changes", () => {
    const basePayload: DispatchMod.WebhookPayload = {
      id: "evt-1",
      event: "task.updated",
      occurredAt: "2026-12-03T08:00:00.000Z",
      viaAgent: true,
      actor: { id: 7, username: "alice", displayName: "Alice" },
      project: { id: 3, key: "ENG", name: "Engineering" },
      entity: { type: "task", id: 101, key: "ENG-12", title: "Pump Sizing Calculation" },
      changes: [{ field: "status", from: { label: "Todo" }, to: { label: "In Review" } }],
      meta: { summary: "Updated hydraulic head margin" },
    };

    const generic = formattersMod.formatWebhookDeliveryBody("generic_json", basePayload);
    assert.equal(generic, JSON.stringify(basePayload));

    const wecomRaw = formattersMod.formatWebhookDeliveryBody("wecom_markdown", basePayload);
    const wecom = JSON.parse(wecomRaw) as { msgtype: string; markdown: { content: string } };
    assert.equal(wecom.msgtype, "markdown");
    assert.match(wecom.markdown.content, /task\.updated/);
    assert.match(wecom.markdown.content, /via Agent/);
    assert.match(wecom.markdown.content, /ENG-12/);
    assert.match(wecom.markdown.content, /Pump Sizing Calculation/);
    assert.match(wecom.markdown.content, /Alice/);
    assert.match(wecom.markdown.content, /Todo/);
    assert.match(wecom.markdown.content, /In Review/);
    assert.match(wecom.markdown.content, /Updated hydraulic head margin/);

    const feishuRaw = formattersMod.formatWebhookDeliveryBody("feishu_card", basePayload);
    const feishu = JSON.parse(feishuRaw) as {
      msg_type: string;
      card: {
        header: { title: { tag: string; content: string }; template: string };
        elements: Array<{ tag: string; content?: string; elements?: Array<{ content: string }> }>;
      };
    };
    assert.equal(feishu.msg_type, "interactive");
    assert.equal(feishu.card.header.title.tag, "plain_text");
    assert.equal(feishu.card.header.template, "blue");
    assert.match(feishu.card.header.title.content, /via Agent/);
    const cardMd = feishu.card.elements.find((e) => e.tag === "markdown")?.content ?? "";
    assert.match(cardMd, /ENG-12/);
    assert.match(cardMd, /via Agent/);

    // Human-only event omits via Agent tag; created -> turquoise, deleted -> orange
    const createdHuman: DispatchMod.WebhookPayload = {
      ...basePayload,
      event: "doc.created",
      viaAgent: false,
      changes: [],
    };
    const wecomHuman = JSON.parse(formattersMod.formatWebhookDeliveryBody("wecom_markdown", createdHuman)) as {
      markdown: { content: string };
    };
    assert.doesNotMatch(wecomHuman.markdown.content, /via Agent/);
    const feishuCreated = JSON.parse(formattersMod.formatWebhookDeliveryBody("feishu_card", createdHuman)) as {
      card: { header: { template: string } };
    };
    assert.equal(feishuCreated.card.header.template, "turquoise");

    const feishuDeleted = JSON.parse(
      formattersMod.formatWebhookDeliveryBody("feishu_card", { ...createdHuman, event: "doc.deleted" }),
    ) as { card: { header: { template: string } } };
    assert.equal(feishuDeleted.card.header.template, "orange");

    // Signature helper computes HMAC over the exact transmitted formatted body
    const sig = dispatchMod.sign("whsec_test", 1700000000, feishuRaw);
    const expectedSig = "sha256=" + createHmac("sha256", "whsec_test").update(`1700000000.${feishuRaw}`).digest("hex");
    assert.equal(sig, expectedSig);
  });

  it("formats task.daily_digest for wecom_markdown and feishu_card with counts and SLA template color", () => {
    const digestPayload: DispatchMod.WebhookPayload = {
      id: "evt-digest",
      event: "task.daily_digest",
      occurredAt: "2026-12-03T01:00:00.000Z",
      viaAgent: false,
      actor: null,
      project: { id: 3, key: "ENG", name: "Engineering" },
      entity: { type: "task", id: 3, title: "Daily digest (2026-12-03)" },
      changes: [],
      meta: {
        date: "2026-12-03",
        timeZone: "Asia/Shanghai",
        counts: { overdue: 2, followUpDue: 1, waiting: 3, waitingWarn: 1, waitingEscalate: 1 },
        overdue: [{ key: "ENG-1", title: "Overdue Valve Spec", dueDate: "2026-12-01", assignee: "Bob" }],
        followUpDue: [{ key: "ENG-2", title: "Vendor Reply Check", nextFollowUpDate: "2026-12-03" }],
        waiting: [{ key: "ENG-3", title: "Client Approval", waitingOn: "ARAMCO", waitingDays: 12, waitingSlaLevel: "escalate" }],
      },
    };

    const wecom = JSON.parse(formattersMod.formatWebhookDeliveryBody("wecom_markdown", digestPayload)) as {
      msgtype: string;
      markdown: { content: string };
    };
    assert.equal(wecom.msgtype, "markdown");
    assert.match(wecom.markdown.content, /Daily Digest \(2026-12-03\)/);
    assert.match(wecom.markdown.content, /Overdue: \*\*2\*\*/);
    assert.match(wecom.markdown.content, /Follow-up Due: \*\*1\*\*/);
    assert.match(wecom.markdown.content, /Waiting: \*\*3\*\* \(Warn 1, Escalate 1\)/);
    assert.match(wecom.markdown.content, /ENG-1/);
    assert.match(wecom.markdown.content, /ENG-3/);

    const feishu = JSON.parse(formattersMod.formatWebhookDeliveryBody("feishu_card", digestPayload)) as {
      msg_type: string;
      card: { header: { template: string; title: { content: string } }; elements: Array<{ tag: string; content?: string }> };
    };
    assert.equal(feishu.msg_type, "interactive");
    assert.equal(feishu.card.header.template, "orange");
    assert.match(feishu.card.header.title.content, /Daily Digest \(2026-12-03\)/);
    const md = feishu.card.elements.find((e) => e.tag === "markdown")?.content ?? "";
    assert.match(md, /ENG-2/);
    assert.match(md, /ARAMCO/);

    // Calm digest without overdue or escalate uses blue template
    const calmPayload: DispatchMod.WebhookPayload = {
      ...digestPayload,
      meta: {
        date: "2026-12-03",
        counts: { overdue: 0, followUpDue: 1, waiting: 1, waitingWarn: 0, waitingEscalate: 0 },
        overdue: [],
        followUpDue: [],
        waiting: [],
      },
    };
    const feishuCalm = JSON.parse(formattersMod.formatWebhookDeliveryBody("feishu_card", calmPayload)) as {
      card: { header: { template: string } };
    };
    assert.equal(feishuCalm.card.header.template, "blue");
  });

  it("validates notificationPrefs against NOTIFICATION_TYPES and filters recipients in notify()", async () => {
    const valid = usersMod.updateMeInput.parse({
      notificationPrefs: { disabledTypes: ["task_assigned", "doc_updated"] },
    });
    assert.deepEqual(valid.notificationPrefs?.disabledTypes, ["task_assigned", "doc_updated"]);

    assert.throws(() =>
      usersMod.updateMeInput.parse({
        notificationPrefs: { disabledTypes: ["not_a_real_notification_type"] },
      }),
    );

    const sampleUsers = [
      { id: 1, notificationPrefs: {} },
      { id: 2, notificationPrefs: { disabledTypes: ["task_assigned"] } },
      { id: 3, notificationPrefs: { disabledTypes: ["doc_updated"] } },
      { id: 4, notificationPrefs: null },
    ];
    assert.deepEqual(
      notificationsMod.filterNotificationRecipients(sampleUsers, "task_assigned").map((u) => u.id),
      [1, 3, 4],
    );

    // Verify notify() excludes recipients with disabledTypes containing entry.type
    let insertedRows: Array<Record<string, unknown>> = [];
    const mockTx = {
      select: () => ({
        from: () => ({
          where: async () => [
            { id: 2, notificationPrefs: { disabledTypes: ["task_follow_up"] } },
            { id: 3, notificationPrefs: { disabledTypes: ["doc_updated"] } },
            { id: 4, notificationPrefs: {} },
          ],
        }),
      }),
      insert: () => ({
        values: async (rows: Array<Record<string, unknown>>) => {
          insertedRows = rows;
        },
      }),
    } as unknown as Parameters<typeof notificationsMod.notify>[0];

    const actor = {
      user: { id: 1 },
      viaApiKey: true,
    } as unknown as Parameters<typeof notificationsMod.notify>[1];

    await notificationsMod.notify(mockTx, actor, {
      userIds: [1, 2, 3, 4],
      type: "task_follow_up",
      entityType: "task",
      entityId: 55,
      data: { taskKey: "ENG-55" },
    });

    assert.deepEqual(
      insertedRows.map((r) => r.userId),
      [3, 4],
    );
    assert.equal((insertedRows[0]?.data as Record<string, unknown>)?.viaAgent, true);
  });
});
