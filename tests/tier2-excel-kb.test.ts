import assert from "node:assert/strict";
import { register } from "node:module";
import { before, describe, it } from "node:test";
import ExcelJS from "exceljs";
import type * as TaskExcelMod from "../src/server/services/task-excel";
import type * as DocsMod from "../src/server/services/docs";

const loaderSource = `
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
function builder(rows) {
  const b = {
    from() { return b; },
    leftJoin() { return b; },
    innerJoin() { return b; },
    where() { return b; },
    orderBy() { return b; },
    groupBy() { return b; },
    limit() { return b; },
    offset() { return b; },
    set() { return b; },
    values() { return b; },
    returning() { return b; },
    onConflictDoNothing() { return b; },
    onConflictDoUpdate() { return b; },
    for() { return b; },
    then(resolve, reject) { return Promise.resolve(rows).then(resolve, reject); },
  };
  return b;
}
function take() {
  const q = globalThis.__tier2Queue || [];
  const rows = q.length ? q.shift() : [];
  return builder(rows);
}
export const db = {
  select: () => take(),
  insert: () => take(),
  update: () => take(),
  delete: () => take(),
  execute: () => Promise.resolve((globalThis.__tier2ExecQueue || []).shift() || []),
  transaction: (fn) => fn(db),
};
\`);
const DISPATCH = stub("export async function enqueueWebhookEvent() {}");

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
  if (specifier === "next/server" || specifier === "next/headers") return { url: NEXT_SERVER, shortCircuit: true };
  if (specifier === "drizzle-orm" || specifier === "drizzle-orm/pg-core") return { url: DRIZZLE, shortCircuit: true };
  if (specifier === "@/db" || specifier === "@/db/schema") return { url: DB, shortCircuit: true };
  if (specifier.endsWith("webhooks/dispatch")) return { url: DISPATCH, shortCircuit: true };
  if (specifier.startsWith("@/")) {
    const hit = resolveTsFile(path.join(root, "src", specifier.slice(2)));
    if (hit) return { url: hit, shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const hit = resolveTsFile(path.resolve(parentDir, specifier));
    if (hit) return { url: hit, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
`;

let taskExcel: typeof TaskExcelMod;
let docsSvc: typeof DocsMod;

before(async () => {
  register(`data:text/javascript,${encodeURIComponent(loaderSource)}`, import.meta.url);
  taskExcel = await import("../src/server/services/task-excel");
  docsSvc = await import("../src/server/services/docs");
});

const adminActor = {
  user: {
    id: 1,
    username: "alice",
    displayName: "Alice Zhang",
    role: "super_admin",
    departmentId: 1,
    avatarColor: null,
  },
  viaApiKey: false,
} as unknown as Parameters<typeof TaskExcelMod.importTasksWorkbook>[0];

describe("Tier 2 Excel Upsert & Custom Fields", () => {
  it("parses [CF:<key>] and CF:<key> headers deterministically", () => {
    assert.equal(taskExcel.parseCustomFieldHeader("Doc No. [CF:doc_no]"), "doc_no");
    assert.equal(taskExcel.parseCustomFieldHeader("文档编号 [CF:doc_no] *"), "doc_no");
    assert.equal(taskExcel.parseCustomFieldHeader("Vendor [cf:vendor_code]"), "vendor_code");
    assert.equal(taskExcel.parseCustomFieldHeader("CF:budget_usd"), "budget_usd");
    assert.equal(taskExcel.parseCustomFieldHeader("Title"), null);
    assert.equal(taskExcel.parseCustomFieldHeader("Invalid [CF:123bad]"), null);
  });

  it("coerces and formats custom-field cell values across all types", () => {
    const memberByUsername = new Map([["alice", { id: 10, username: "alice", displayName: "Alice Zhang" }]]);
    const memberByDisplayName = new Map([["alice zhang", [{ id: 10, username: "alice", displayName: "Alice Zhang" }]]]);

    const numDef = { type: "number" as const, options: null };
    assert.deepEqual(taskExcel.coerceCustomFieldCellValue(numDef, "42.5"), { ok: true, value: 42.5 });
    assert.deepEqual(taskExcel.coerceCustomFieldCellValue(numDef, "not-a-num"), { ok: false, error: "custom_field_invalid" });

    const dateDef = { type: "date" as const, options: null };
    assert.deepEqual(taskExcel.coerceCustomFieldCellValue(dateDef, "2026-12-02"), { ok: true, value: "2026-12-02" });
    assert.deepEqual(taskExcel.coerceCustomFieldCellValue(dateDef, "2026-02-30"), { ok: false, error: "custom_field_invalid" });

    const selectDef = {
      type: "select" as const,
      options: [
        { value: "ifc", label: "IFC Issued" },
        { value: "ifa", label: "IFA Review" },
      ],
    };
    assert.deepEqual(taskExcel.coerceCustomFieldCellValue(selectDef, "IFA Review"), { ok: true, value: "ifa" });
    assert.deepEqual(taskExcel.coerceCustomFieldCellValue(selectDef, "IFC"), { ok: true, value: "ifc" });
    assert.deepEqual(taskExcel.coerceCustomFieldCellValue(selectDef, "unknown"), { ok: false, error: "custom_field_invalid" });
    assert.equal(taskExcel.formatCustomFieldCellValue(selectDef, "ifc"), "IFC Issued");

    const multiDef = {
      type: "multi_select" as const,
      options: [
        { value: "elec", label: "Electrical" },
        { value: "inst", label: "Instrument" },
      ],
    };
    assert.deepEqual(taskExcel.coerceCustomFieldCellValue(multiDef, "Electrical; inst, elec"), {
      ok: true,
      value: ["elec", "inst"],
    });
    assert.equal(taskExcel.formatCustomFieldCellValue(multiDef, ["elec", "inst"]), "Electrical, Instrument");

    const userDef = { type: "user" as const, options: null };
    assert.deepEqual(
      taskExcel.coerceCustomFieldCellValue(userDef, "@alice", { memberByUsername, memberByDisplayName }),
      { ok: true, value: 10 },
    );
    assert.deepEqual(
      taskExcel.coerceCustomFieldCellValue(userDef, "Alice Zhang", { memberByUsername, memberByDisplayName }),
      { ok: true, value: 10 },
    );
    assert.equal(
      taskExcel.formatCustomFieldCellValue(userDef, 10, new Map([[10, { username: "alice", displayName: "Alice Zhang" }]])),
      "alice",
    );
  });

  it("evaluates Key upsert rows (create, update, unchanged, follow-up-only, task_not_found)", () => {
    const lookup: TaskExcelMod.TaskUpsertLookup = {
      projectKey: "ENG",
      statuses: [
        { id: 1, key: "todo", name: "To Do", category: "todo" },
        { id: 2, key: "in_progress", name: "In Progress", category: "in_progress" },
        { id: 3, key: "done", name: "Done", category: "done" },
      ],
      types: [{ id: 10, key: "task", name: "Task" }],
      priorities: [{ id: 20, key: "high", name: "High" }],
      disciplines: [
        { code: "electrical", name: "电气", nameEn: "Electrical", isActive: true },
        { code: "piping", name: "管道", nameEn: "Piping", isActive: true },
      ],
      members: [{ id: 5, username: "bob", displayName: "Bob Li" }],
      existingTasks: [
        {
          id: 101,
          number: 1,
          parentId: null,
          title: "Cable schedule review",
          description: null,
          statusId: 1,
          typeId: 10,
          priorityId: 20,
          discipline: "electrical",
          assigneeId: 5,
          reviewerId: null,
          startDate: null,
          dueDate: "2026-12-15",
          nextFollowUpDate: null,
          nextAction: "Verify tray fill",
          waitingOn: null,
          estimateHours: "8",
          customFields: { doc_no: "DOC-001", stage: "ifa" },
        },
        {
          id: 102,
          number: 2,
          parentId: null,
          title: "Closed baseline task",
          description: null,
          statusId: 3,
          typeId: 10,
          priorityId: null,
          discipline: null,
          assigneeId: null,
          reviewerId: null,
          startDate: null,
          dueDate: null,
          nextFollowUpDate: null,
          nextAction: null,
          waitingOn: null,
          estimateHours: null,
          customFields: {},
        },
      ],
      customFields: [
        { id: 1, projectId: 1, key: "doc_no", name: "Doc No.", type: "text", options: null, required: true, sortOrder: 1 },
        {
          id: 2,
          projectId: 1,
          key: "stage",
          name: "Stage",
          type: "select",
          options: [
            { value: "ifa", label: "IFA" },
            { value: "ifc", label: "IFC" },
          ],
          required: false,
          sortOrder: 2,
        },
      ],
      presentCustomFieldKeys: new Set(["doc_no", "stage"]),
    };

    const blankValues = {
      key: "",
      parent: "",
      title: "",
      description: "",
      status: "",
      type: "",
      priority: "",
      discipline: "",
      assignee: "",
      reviewer: "",
      startDate: "",
      dueDate: "",
      nextFollowUpDate: "",
      nextAction: "",
      waitingOn: "",
      estimateHours: "",
      newFollowUp: "",
    };

    // 1. Blank Key -> create
    const createdRow = taskExcel.evaluateTaskImportRow(
      2,
      { ...blankValues, title: "New panel sizing", discipline: "Electrical", status: "todo" },
      { doc_no: "DOC-009", stage: "IFC" },
      lookup,
    );
    assert.equal(createdRow.action, "create");
    assert.equal(createdRow.discipline, "electrical");
    assert.deepEqual(createdRow.customFields, { doc_no: "DOC-009", stage: "ifc" });

    // 2. Identical existing row -> unchanged
    const unchangedRow = taskExcel.evaluateTaskImportRow(
      3,
      {
        ...blankValues,
        key: "ENG-1",
        title: "Cable schedule review",
        status: "To Do",
        discipline: "电气",
        assignee: "Bob Li",
        dueDate: "2026-12-15",
      },
      { doc_no: "DOC-001", stage: "IFA" },
      lookup,
    );
    assert.equal(unchangedRow.action, "unchanged");
    assert.equal(unchangedRow.changes?.length, 0);

    // 3. Closed existing row re-imported with same closed status -> unchanged
    const unchangedClosed = taskExcel.evaluateTaskImportRow(
      4,
      { ...blankValues, key: "ENG-2", status: "Done" },
      {},
      lookup,
    );
    assert.equal(unchangedClosed.action, "unchanged");

    // 4. Follow-up only on existing Key -> update
    const followUpOnly = taskExcel.evaluateTaskImportRow(
      5,
      { ...blankValues, key: "ENG-1", newFollowUp: "Vendor confirmed cable glands" },
      {},
      lookup,
    );
    assert.equal(followUpOnly.action, "update");
    assert.equal(followUpOnly.changes?.length, 0);
    assert.equal(followUpOnly.followUpSummary, "Vendor confirmed cable glands");

    // 5. Field + custom field diffs -> update
    const updatedRow = taskExcel.evaluateTaskImportRow(
      6,
      { ...blankValues, key: "ENG-1", status: "In Progress", discipline: "piping" },
      { doc_no: "DOC-001-REV1" },
      lookup,
    );
    assert.equal(updatedRow.action, "update");
    assert.deepEqual(updatedRow.changes, [
      { field: "status", from: "To Do", to: "In Progress" },
      { field: "discipline", from: "electrical", to: "piping" },
      { field: "Doc No. [CF:doc_no]", from: "DOC-001", to: "DOC-001-REV1" },
    ]);

    // 6. Unknown / cross-project Key -> task_not_found
    const notFoundRow = taskExcel.evaluateTaskImportRow(
      7,
      { ...blankValues, key: "OTHER-99", title: "Cross project" },
      {},
      lookup,
    );
    assert.equal(notFoundRow.action, "error");
    assert.equal(notFoundRow.error, "task_not_found");
    assert.deepEqual(notFoundRow.errors, ["task_not_found"]);
  });

  it("imports a real xlsx workbook via importTasksWorkbook(dryRun: true) and returns summary counts", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Tasks");
    ws.addRow(["Key", "Title", "Discipline", "New Follow-Up", "Doc No. [CF:doc_no]"]);
    ws.addRow(["", "New grounding check", "electrical", "", "DOC-10"]);
    ws.addRow(["ENG-1", "Existing task", "electrical", "Followed up today", "DOC-01"]);
    ws.addRow(["ENG-1", "Existing task", "electrical", "", "DOC-01"]);
    ws.addRow(["BAD-99", "Wrong project", "electrical", "", "DOC-99"]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

    (globalThis as Record<string, unknown>).__tier2Queue = [
      [{ id: 1, key: "ENG", name: "Eng", status: "active" }], // project lookup
      [{ status: "active" }], // assertCanEditContent
      [{ id: 1, projectId: 1, key: "doc_no", name: "Doc No.", type: "text", options: null, required: false, sortOrder: 1 }], // customFieldsForProject
      [{ id: 1, key: "todo", name: "To Do", category: "todo" }], // statuses
      [{ id: 10, key: "task", name: "Task" }], // types
      [{ id: 20, key: "medium", name: "Medium" }], // priorities
      [{ id: 1, code: "electrical", name: "电气", nameEn: "Electrical", isActive: true }], // disciplines
      [{ id: 5, username: "bob", displayName: "Bob" }], // members
      [
        {
          id: 101,
          number: 1,
          parentId: null,
          title: "Existing task",
          description: null,
          statusId: 1,
          typeId: 10,
          priorityId: 20,
          discipline: "electrical",
          assigneeId: null,
          reviewerId: null,
          startDate: null,
          dueDate: null,
          nextFollowUpDate: null,
          nextAction: null,
          waitingOn: null,
          estimateHours: null,
          customFields: { doc_no: "DOC-01" },
        },
      ], // existingTasks
    ];

    const res = await taskExcel.importTasksWorkbook(adminActor, "ENG", ab, { dryRun: true });
    assert.equal(res.dryRun, true);
    assert.equal(res.projectKey, "ENG");
    assert.deepEqual(res.summary, {
      created: 1,
      updated: 1,
      unchanged: 1,
      followUpsAdded: 1,
      errors: 1,
    });
    assert.equal(res.rows[0].action, "create");
    assert.equal(res.rows[1].action, "update");
    assert.equal(res.rows[1].followUpSummary, "Followed up today");
    assert.equal(res.rows[2].action, "unchanged");
    assert.equal(res.rows[3].action, "error");
    assert.equal(res.rows[3].error, "task_not_found");
  });
});

describe("Tier 2 Knowledge Base Trash, Restore & Markdown Export", () => {
  it("escapes YAML frontmatter scalars safely against colons, quotes, newlines, and booleans", () => {
    assert.equal(docsSvc.escapeYamlScalar("effective"), "effective");
    assert.equal(docsSvc.escapeYamlScalar("2026-12-02"), "2026-12-02");
    assert.equal(docsSvc.escapeYamlScalar("1.0"), '"1.0"');
    assert.equal(docsSvc.escapeYamlScalar("true"), '"true"');
    assert.equal(docsSvc.escapeYamlScalar('Title: "Phase 1" #draft'), '"Title: \\"Phase 1\\" #draft"');
    assert.equal(docsSvc.escapeYamlScalar("Line1\n---\nLine2"), '"Line1\\n---\\nLine2"');

    const fm = docsSvc.formatDocYamlFrontmatter({
      title: 'Pump Spec: "P-101"',
      docNo: "ENG-DOC-01",
      docType: "baseline",
      discipline: "mechanical",
      revision: "1.0",
      docStatus: "effective",
      sourceParty: "Client / EPC",
      effectiveDate: "2026-12-02",
    });
    assert.ok(fm.startsWith("---\n") && fm.endsWith("\n---"));
    assert.match(fm, /^title: "Pump Spec: \\"P-101\\""$/m);
    assert.match(fm, /^docNo: ENG-DOC-01$/m);
    assert.match(fm, /^revision: "1\.0"$/m);
    assert.match(fm, /^docStatus: effective$/m);
    assert.match(fm, /^effectiveDate: 2026-12-02$/m);
  });

  it("generates filesystem-safe Markdown filenames", () => {
    assert.equal(docsSvc.safeMarkdownFilename("Pump / Valve: Spec?", "ENG-01", 7), "ENG-01-Pump-Valve-Spec.md");
    assert.equal(docsSvc.safeMarkdownFilename("???", null, 42), "doc-42.md");
  });

  it("orders document subtrees in deterministic DFS pre-order and guards cycles", () => {
    const nodes = [
      { id: 1, parentId: null, sortOrder: 1 },
      { id: 3, parentId: 1, sortOrder: 2 },
      { id: 2, parentId: 1, sortOrder: 1 },
      { id: 4, parentId: 2, sortOrder: 1 },
      { id: 5, parentId: 4, sortOrder: 1 },
    ];
    const ordered = docsSvc.orderDocSubtreeDfs(1, nodes);
    assert.deepEqual(
      ordered.map((x) => [x.node.id, x.depth]),
      [
        [1, 0],
        [2, 1],
        [4, 2],
        [5, 3],
        [3, 1],
      ],
    );
  });

  it("reparents restored root documents to space root when parent is missing or still deleted", () => {
    assert.equal(docsSvc.resolveRestoredParentId(null, new Set([10])), null);
    assert.equal(docsSvc.resolveRestoredParentId(10, new Set([10, 11])), 10);
    assert.equal(docsSvc.resolveRestoredParentId(99, new Set([10, 11])), null);
  });

  it("exports single and nested subtree Markdown with YAML frontmatter", async () => {
    const rootDoc = {
      id: 10,
      parentId: null,
      scope: "org",
      departmentId: null,
      projectId: null,
      title: "Root: Standard",
      docNo: "STD-01",
      docType: "baseline",
      discipline: "electrical",
      revision: "A",
      docStatus: "effective",
      sourceParty: "Owner",
      effectiveDate: "2026-12-02",
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Root body" }] }] },
      contentText: "Root body",
      sortOrder: 1,
    };
    const childDoc = {
      ...rootDoc,
      id: 11,
      parentId: 10,
      title: "Child Section",
      docNo: "STD-01-A",
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Child body" }] }] },
      contentText: "Child body",
      sortOrder: 1,
    };

    (globalThis as Record<string, unknown>).__tier2Queue = [[rootDoc], [rootDoc, childDoc]];
    (globalThis as Record<string, unknown>).__tier2ExecQueue = [[{ id: 10 }, { id: 11 }]];

    const res = await docsSvc.exportDocMarkdown(adminActor, 10, { includeChildren: true });
    assert.equal(res.pageCount, 2);
    assert.equal(res.filename, "STD-01-Root-Standard.md");
    assert.ok(res.markdown.includes('title: "Root: Standard"'));
    assert.ok(res.markdown.includes("Root body"));
    assert.ok(res.markdown.includes("\n---\n\n## Child Section\n\nChild body"));
  });
});
