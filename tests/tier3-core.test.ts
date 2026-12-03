import assert from "node:assert/strict";
import { register } from "node:module";
import { before, describe, it } from "node:test";
import type * as RecurringMod from "../src/server/webhooks/recurring-tasks";
import type * as TasksMod from "../src/server/services/tasks";
import type * as WeeklyMod from "../src/server/services/weekly-reports";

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
export const eq = () => ({});
export const and = () => ({});
export const or = () => ({});
export const asc = () => ({});
export const desc = () => ({});
export const between = () => ({});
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
export const alias = () => new Proxy({}, { get: () => ({}) });
export function sql() { return { as() { return this; } }; }
sql.raw = () => ({});
sql.join = () => ({});
\`);
const DB = stub(\`
const enumProxy = { enumValues: ["text", "number", "date", "select", "multi_select", "user"] };
function deep() { return new Proxy(function () {}, { get: () => deep(), apply: () => deep() }); }
export const schema = new Proxy({
  customFieldType: enumProxy,
  entityType: { enumValues: ["task", "doc", "project"] },
  projectMemberRole: { enumValues: ["owner", "admin", "member", "viewer"] },
  docScope: { enumValues: ["org", "department", "project"] },
}, {
  get(target, prop) { return prop in target ? target[prop] : deep(); },
});
export const db = deep();
\`);
const DISPATCH = stub("export async function enqueueWebhookEvent() {} export async function processDueDeliveries() {}");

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
  if (specifier.endsWith("webhooks/dispatch") || specifier === "./dispatch") return { url: DISPATCH, shortCircuit: true };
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

let weeklyMod: typeof WeeklyMod;
let tasksMod: typeof TasksMod;
let recurringMod: typeof RecurringMod;

before(async () => {
  weeklyMod = await import("../src/server/services/weekly-reports");
  tasksMod = await import("../src/server/services/tasks");
  recurringMod = await import("../src/server/webhooks/recurring-tasks");
});

describe("Tier 3 Core Backend", () => {
  it("computes weekStartOf for Monday (1) and Sunday (0) across boundaries", () => {
    // 2026-12-03 is Thursday
    assert.equal(weeklyMod.weekStartOf("2026-12-03", 1), "2026-11-30");
    assert.equal(weeklyMod.weekStartOf("2026-12-03", 0), "2026-11-29");
    // 2026-12-06 is Sunday
    assert.equal(weeklyMod.weekStartOf("2026-12-06", 1), "2026-11-30");
    assert.equal(weeklyMod.weekStartOf("2026-12-06", 0), "2026-12-06");
    // 2026-12-07 is Monday
    assert.equal(weeklyMod.weekStartOf("2026-12-07", 1), "2026-12-07");
    assert.equal(weeklyMod.weekStartOf("2026-12-07", 0), "2026-12-06");
  });

  it("enforces workflow transition gates for reviewer, evidence, and custom fields", () => {
    // Missing reviewer on review
    assert.throws(
      () =>
        tasksMod.evaluateWorkflowGates({
          beforeCategory: "in_progress",
          targetCategory: "review",
          workflowRules: { requireReviewerOnReview: true },
          reviewerId: null,
          hasEvidence: false,
          typeKey: "task",
          customFields: {},
        }),
      (err: unknown) => (err as { details?: { code?: string } })?.details?.code === "workflow_gate_reviewer_required",
    );

    // Missing evidence on review
    assert.throws(
      () =>
        tasksMod.evaluateWorkflowGates({
          beforeCategory: "in_progress",
          targetCategory: "review",
          workflowRules: { requireReviewerOnReview: true, requireEvidenceOnReview: true },
          reviewerId: 42,
          hasEvidence: false,
          typeKey: "task",
          customFields: {},
        }),
      (err: unknown) => (err as { details?: { code?: string } })?.details?.code === "workflow_gate_evidence_required",
    );

    // Missing custom fields on review and done
    assert.throws(
      () =>
        tasksMod.evaluateWorkflowGates({
          beforeCategory: "review",
          targetCategory: "done",
          workflowRules: { requiredCustomFieldsByType: { tq_rfi: ["doc_no", "vendor_code"] } },
          reviewerId: 42,
          hasEvidence: true,
          typeKey: "tq_rfi",
          customFields: { doc_no: "TQ-001", vendor_code: "   " },
        }),
      (err: unknown) =>
        (err as { details?: { code?: string; missingFields?: string[] } })?.details?.code ===
          "workflow_gate_custom_field_required" &&
        (err as { details?: { missingFields?: string[] } })?.details?.missingFields?.[0] === "vendor_code",
    );

    // Passes when satisfied, and skipped if staying in same category
    tasksMod.evaluateWorkflowGates({
      beforeCategory: "in_progress",
      targetCategory: "review",
      workflowRules: {
        requireReviewerOnReview: true,
        requireEvidenceOnReview: true,
        requiredCustomFieldsByType: { tq_rfi: ["doc_no"] },
      },
      reviewerId: 42,
      hasEvidence: true,
      typeKey: "tq_rfi",
      customFields: { doc_no: "TQ-001" },
    });

    tasksMod.evaluateWorkflowGates({
      beforeCategory: "review",
      targetCategory: "review",
      workflowRules: { requireReviewerOnReview: true },
      reviewerId: null,
      hasEvidence: false,
      typeKey: null,
      customFields: {},
    });
  });

  it("validates 3-level WBS templates, expands dates, and advances recurring nextRunDate", () => {
    const sorted = recurringMod.validateTemplateItems([
      { tempId: "l3", parentTempId: "l2", title: "Level 3", startOffsetDays: 2, dueOffsetDays: 5 },
      { tempId: "l2", parentTempId: "l1", title: "Level 2", startOffsetDays: 1, dueOffsetDays: 6 },
      { tempId: "l1", parentTempId: null, title: "Level 1", startOffsetDays: 0, dueOffsetDays: 7 },
    ]);
    assert.deepEqual(
      sorted.map((i) => i.tempId),
      ["l1", "l2", "l3"],
    );

    assert.deepEqual(recurringMod.expandTemplateItemDates({ startOffsetDays: 2, dueOffsetDays: 10 }, "2026-12-28"), {
      startDate: "2026-12-30",
      dueDate: "2027-01-07",
    });

    // Reject 4-level hierarchy
    assert.throws(
      () =>
        recurringMod.validateTemplateItems([
          { tempId: "a", title: "1" },
          { tempId: "b", parentTempId: "a", title: "2" },
          { tempId: "c", parentTempId: "b", title: "3" },
          { tempId: "d", parentTempId: "c", title: "4" },
        ]),
      /at most 3 levels/,
    );

    // Reject cycle
    assert.throws(
      () =>
        recurringMod.validateTemplateItems([
          { tempId: "a", parentTempId: "b", title: "A" },
          { tempId: "b", parentTempId: "a", title: "B" },
        ]),
      /Cycle detected/,
    );

    // Recurrence date math (daily, weekly with dayOfWeek, monthly clamping)
    assert.equal(recurringMod.computeNextRunDate({ frequency: "daily", interval: 3 }, "2026-12-30"), "2027-01-02");
    // 2026-12-03 is Thursday (4); next weekly with dayOfWeek=1 (Monday) -> 2026-12-07
    assert.equal(
      recurringMod.computeNextRunDate({ frequency: "weekly", interval: 1, dayOfWeek: 1 }, "2026-12-03"),
      "2026-12-07",
    );
    // Jan 31 + 1 month clamps to Feb 28 (non-leap 2026) and Feb 29 (leap 2028)
    assert.equal(
      recurringMod.computeNextRunDate({ frequency: "monthly", interval: 1, dayOfMonth: 31 }, "2026-01-31"),
      "2026-02-28",
    );
    assert.equal(
      recurringMod.computeNextRunDate({ frequency: "monthly", interval: 1, dayOfMonth: 31 }, "2028-01-31"),
      "2028-02-29",
    );

    // Idempotency key deterministic & <= 128 chars
    assert.equal(recurringMod.buildTemplateItemIdempotencyKey("tpl:7:2026-12-03", "l1"), "tpl:7:2026-12-03:l1");
    const longKey = recurringMod.buildTemplateItemIdempotencyKey("tpl:999:2026-12-03", "x".repeat(140));
    assert.ok(longKey.length <= 128);
  });

  it("computes dependency delay propagation risk across overdue, after_due, and after_start", () => {
    const today = "2026-12-03";
    const risk = tasksMod.computeDependencyRisk(
      { startDate: "2026-12-05", dueDate: "2026-12-10", statusCategory: "todo" },
      [
        { key: "EP-1", title: "Overdue pred", dueDate: "2026-12-01", statusCategory: "in_progress" },
        { key: "EP-2", title: "After due pred", dueDate: "2026-12-15", statusCategory: "todo" },
        { key: "EP-3", title: "After start pred", dueDate: "2026-12-08", statusCategory: "todo" },
        { key: "EP-4", title: "Closed overdue pred", dueDate: "2026-11-20", statusCategory: "done" },
      ],
      today,
    );
    assert.ok(risk?.atRisk);
    assert.deepEqual(
      risk?.reasons.map((r) => [r.key, r.reason]),
      [
        ["EP-1", "predecessor_overdue"],
        ["EP-2", "predecessor_after_due"],
        ["EP-3", "predecessor_after_start"],
      ],
    );

    // Closed tasks never flag dependency risk
    assert.equal(
      tasksMod.computeDependencyRisk(
        { startDate: "2026-12-05", dueDate: "2026-12-10", statusCategory: "done" },
        [{ key: "EP-1", title: "Overdue pred", dueDate: "2026-12-01", statusCategory: "in_progress" }],
        today,
      ),
      null,
    );

    // No risk when open predecessor finishes on/before task startDate and >= today
    assert.equal(
      tasksMod.computeDependencyRisk(
        { startDate: "2026-12-05", dueDate: "2026-12-10", statusCategory: "todo" },
        [{ key: "EP-5", title: "On track", dueDate: "2026-12-04", statusCategory: "in_progress" }],
        today,
      ),
      null,
    );
  });
});
