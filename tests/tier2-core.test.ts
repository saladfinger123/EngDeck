import assert from "node:assert/strict";
import { register } from "node:module";
import { before, describe, it } from "node:test";
import type * as DigestMod from "../src/server/webhooks/daily-digest";
import type * as ProposalsMod from "../src/server/services/proposals";
import type * as ExternalPartiesMod from "../src/server/services/external-parties";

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

let digestMod: typeof DigestMod;
let proposalsMod: typeof ProposalsMod;
let externalPartiesMod: typeof ExternalPartiesMod;

before(async () => {
  digestMod = await import("../src/server/webhooks/daily-digest");
  proposalsMod = await import("../src/server/services/proposals");
  externalPartiesMod = await import("../src/server/services/external-parties");
});

describe("Tier 2 Core Backend", () => {
  it("validates intra-batch $tempId DAG order and rejects cycles/forward/mismatched refs", () => {
    // Valid multi-step task + doc chain
    const defined = proposalsMod.validateProposalBatchRefs([
      { tempId: "$t1", operation: "create_task", payload: { projectId: 1, title: "Parent" } },
      { tempId: "$t2", operation: "create_task", payload: { projectId: 1, title: "Child", parentId: "$t1" } },
      { operation: "update_task", targetRef: "$t2", payload: { waitingOn: "ARAMCO" } },
      { operation: "add_follow_up", targetRef: "$t1", payload: { summary: "Issued", detail: "Sent email" } },
      { tempId: "$d1", operation: "create_doc", payload: { scope: "org", title: "Root Doc" } },
      { tempId: "$d2", operation: "create_doc", payload: { scope: "org", title: "Child Doc", parentId: "$d1" } },
      { operation: "append_doc", targetRef: "$d2", payload: { markdown: "Appended line" } },
      { operation: "update_doc", targetRef: "$d1", payload: { revision: "Rev B" } },
    ]);
    assert.equal(defined.size, 4);

    // Forward reference
    assert.throws(
      () =>
        proposalsMod.validateProposalBatchRefs([
          { operation: "create_task", payload: { projectId: 1, title: "Child", parentId: "$t1" } },
          { tempId: "$t1", operation: "create_task", payload: { projectId: 1, title: "Parent" } },
        ]),
      /must be defined by an earlier item/,
    );

    // Self-reference
    assert.throws(
      () =>
        proposalsMod.validateProposalBatchRefs([
          { tempId: "$t1", operation: "create_task", payload: { projectId: 1, title: "Self", parentId: "$t1" } },
        ]),
      /must be defined by an earlier item/,
    );

    // Duplicate tempId
    assert.throws(
      () =>
        proposalsMod.validateProposalBatchRefs([
          { tempId: "$t1", operation: "create_task", payload: { projectId: 1, title: "A" } },
          { tempId: "$t1", operation: "create_task", payload: { projectId: 1, title: "B" } },
        ]),
      /Duplicate tempId/,
    );

    // Non-creating op defining tempId
    assert.throws(
      () =>
        proposalsMod.validateProposalBatchRefs([
          { tempId: "$t1", operation: "update_task", targetRef: "PRJ-1", payload: { title: "X" } },
        ]),
      /only create_task and create_doc may define tempId/,
    );

    // Cross-entity kind mismatch (task tempId used in append_doc)
    assert.throws(
      () =>
        proposalsMod.validateProposalBatchRefs([
          { tempId: "$t1", operation: "create_task", payload: { projectId: 1, title: "A" } },
          { operation: "append_doc", targetRef: "$t1", payload: { markdown: "bad" } },
        ]),
      /expected a doc reference/,
    );

    // Cross-entity kind mismatch (doc tempId used as task parentId)
    assert.throws(
      () =>
        proposalsMod.validateProposalBatchRefs([
          { tempId: "$d1", operation: "create_doc", payload: { scope: "org", title: "Doc" } },
          { operation: "create_task", payload: { projectId: 1, title: "Task", parentId: "$d1" } },
        ]),
      /expected a task reference/,
    );

    // Invalid tempId syntax
    assert.throws(
      () =>
        proposalsMod.validateProposalBatchRefs([
          { operation: "update_task", targetRef: "$bad id", payload: { title: "X" } },
        ]),
      /invalid \$tempId reference/,
    );
  });

  it("builds proposal diff previews for creates, updates, follow-ups, and doc appends", () => {
    const createPreview = proposalsMod.buildProposalDiffPreview({
      operation: "create_task",
      targetLabel: "MGS ($t1)",
      payload: {
        projectId: 1,
        title: "Submit 33kV SLD",
        discipline: "electrical",
        description: "A".repeat(300),
      },
    });
    assert.equal(createPreview.summary, "Create task: Submit 33kV SLD");
    const descField = createPreview.fields.find((f) => f.field === "description");
    assert.ok(descField);
    assert.equal(descField.before, null);
    assert.match(String(descField.after), /300 chars/);

    const updatePreview = proposalsMod.buildProposalDiffPreview({
      operation: "update_task",
      targetLabel: "MGS-12 Submit 33kV SLD",
      payload: { title: "Submit 33kV SLD Rev B", discipline: "electrical", waitingOn: "CLIENT" },
      beforeSnapshot: { title: "Submit 33kV SLD", discipline: "electrical", waitingOn: null },
    });
    assert.equal(updatePreview.fields.length, 2);
    assert.deepEqual(updatePreview.fields[0], {
      field: "title",
      before: "Submit 33kV SLD",
      after: "Submit 33kV SLD Rev B",
    });
    assert.deepEqual(updatePreview.fields[1], {
      field: "waitingOn",
      before: null,
      after: "CLIENT",
    });

    const deferredUpdate = proposalsMod.buildProposalDiffPreview({
      operation: "update_task",
      targetLabel: "$t1: New Task",
      payload: { waitingOn: "VENDOR-A" },
    });
    assert.deepEqual(deferredUpdate.fields, [
      { field: "waitingOn", before: "(deferred $tempId)", after: "VENDOR-A" },
    ]);

    const appendPreview = proposalsMod.buildProposalDiffPreview({
      operation: "append_doc",
      targetLabel: "DOC-001 Basis of Design",
      payload: { heading: "Rev B Notes", markdown: "Updated cable sizing criteria" },
    });
    assert.equal(appendPreview.summary, "Append to DOC-001 Basis of Design (Rev B Notes)");
  });

  it("computes waitingDays and waitingSlaLevel accurately against project thresholds", () => {
    assert.equal(digestMod.computeWaitingDays(null, "2026-12-10"), 0);
    assert.equal(digestMod.computeWaitingDays("2026-12-12", "2026-12-10"), 0);
    assert.equal(digestMod.computeWaitingDays("2026-12-06", "2026-12-10"), 4);
    assert.equal(digestMod.computeWaitingDays("2026-12-05", "2026-12-10"), 5);
    assert.equal(digestMod.computeWaitingDays("2026-11-30", "2026-12-10"), 10);

    assert.equal(digestMod.computeWaitingSlaLevel(0, 5, 10), "normal");
    assert.equal(digestMod.computeWaitingSlaLevel(4, 5, 10), "normal");
    assert.equal(digestMod.computeWaitingSlaLevel(5, 5, 10), "warn");
    assert.equal(digestMod.computeWaitingSlaLevel(9, 5, 10), "warn");
    assert.equal(digestMod.computeWaitingSlaLevel(10, 5, 10), "escalate");
    assert.equal(digestMod.computeWaitingSlaLevel(3, 2, 4), "warn");
    assert.equal(digestMod.computeWaitingSlaLevel(4, 2, 4), "escalate");
  });

  it("formats external chase-list Markdown tables cleanly in EN and zh-CN", () => {
    const emptyEn = externalPartiesMod.formatChaseListMarkdown([], "en", "2026-12-10");
    assert.match(emptyEn, /External Chase List \(2026-12-10\)/);
    assert.match(emptyEn, /No open external waiting items/);

    const emptyZh = externalPartiesMod.formatChaseListMarkdown([], "zh-CN", "2026-12-10");
    assert.match(emptyZh, /外部催办清单（2026-12-10）/);
    assert.match(emptyZh, /暂无待催办外部事项/);

    const groups: ExternalPartiesMod.ChaseListGroup[] = [
      {
        groupKey: "party:1",
        externalParty: {
          id: 1,
          name: "Acme Switchgear",
          shortCode: "ACME",
          company: "Acme Corp",
          contactName: "Jane Doe",
          email: "jane@example.com",
          phone: "+1-555-0100",
        },
        total: 1,
        maxWaitingDays: 12,
        slaSummary: { normal: 0, warn: 0, escalate: 1 },
        items: [
          {
            id: 99,
            key: "PRJ-12",
            title: "Approve MV Panel | Rev B",
            project: { id: 1, key: "PRJ", name: "Plant Upgrade" },
            discipline: "electrical",
            status: "Waiting",
            priority: "High",
            assignee: "Alice",
            waitingSince: "2026-11-28",
            waitingDays: 12,
            waitingSlaLevel: "escalate",
            waitingOn: "ACME",
            nextAction: "Send reminder\nAttach spec",
            nextFollowUpDate: "2026-12-11",
            dueDate: "2026-12-15",
          },
        ],
      },
    ];

    const enMd = externalPartiesMod.formatChaseListMarkdown(groups, "en", "2026-12-10");
    assert.match(enMd, /### Acme Switchgear \(ACME \/ Acme Corp\) — 1 items \(Escalated 1 \/ Warning 0\) \| Contact: Jane Doe \/ jane@example\.com \/ \+1-555-0100/);
    assert.match(enMd, /\| PRJ-12 \| Approve MV Panel \\\| Rev B \| PRJ \| electrical \| 2026-11-28 \| 12 \| Escalated \| Send reminder Attach spec \| 2026-12-11 \| Alice \|/);

    const zhMd = externalPartiesMod.formatChaseListMarkdown(groups, "zh-CN", "2026-12-10");
    assert.match(zhMd, /### Acme Switchgear（ACME \/ Acme Corp） — 共 1 项（升级 1 \/ 预警 0） \| 联系人：Jane Doe \/ jane@example\.com \/ \+1-555-0100/);
    assert.match(zhMd, /\| PRJ-12 \| Approve MV Panel \\\| Rev B \| PRJ \| electrical \| 2026-11-28 \| 12 \| 升级催办 \| Send reminder Attach spec \| 2026-12-11 \| Alice \|/);
  });
});
