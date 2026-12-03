import assert from "node:assert/strict";
import { register } from "node:module";
import { before, describe, it } from "node:test";
import type * as MarkdownMod from "../src/lib/markdown";
import type * as AuthMod from "../src/server/auth";
import type * as ErrorsMod from "../src/server/errors";
import type * as TasksMod from "../src/server/services/tasks";
import type * as FollowUpsMod from "../src/server/services/follow-ups";
import type * as DocsMod from "../src/server/services/docs";
import type * as SearchMod from "../src/server/services/search";

const stub = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;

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
export const schema = new Proxy({ customFieldType: enumProxy, entityType: { enumValues: ["task", "doc", "project"] }, projectMemberRole: { enumValues: ["owner", "admin", "member", "viewer"] } }, {
  get(target, prop) { return prop in target ? target[prop] : deep(); },
});
export const db = deep();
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

let markdown: typeof MarkdownMod;
let auth: typeof AuthMod;
let errors: typeof ErrorsMod;
let tasks: typeof TasksMod;
let followUps: typeof FollowUpsMod;
let docs: typeof DocsMod;
let search: typeof SearchMod;

before(async () => {
  register(stub(loaderSource));
  markdown = await import("@/lib/markdown");
  auth = await import("@/server/auth");
  errors = await import("@/server/errors");
  tasks = await import("@/server/services/tasks");
  followUps = await import("@/server/services/follow-ups");
  docs = await import("@/server/services/docs");
  search = await import("@/server/services/search");
});

describe("Tier 1 - markdownToHtml & tiptapToHtml", () => {
  it("renders GFM tables, lists, code blocks, headings, inline marks, and hr", () => {
    const md = [
      "# Main Heading",
      "#### Sub Heading",
      "",
      "Text with **bold**, *italic*, ~~old~~, `code`, and [doc](/docs/12).",
      "",
      "| Tag | Spec |",
      "| --- | --- |",
      "| P-101 | Pump A \\| Standby |",
      "",
      "- Item 1",
      "- Item 2",
      "",
      "1. First",
      "2. Second",
      "",
      "- [x] Done",
      "- [ ] Todo",
      "",
      "> Quoted line",
      "",
      "```ts",
      "const x = a < b && c > d;",
      "```",
      "",
      "---",
    ].join("\n");

    const html = markdown.markdownToHtml(md);
    assert.match(html, /<h1>Main Heading<\/h1>/);
    assert.match(html, /<h4>Sub Heading<\/h4>/);
    assert.match(html, /<strong>bold<\/strong>/);
    assert.match(html, /<em>italic<\/em>/);
    assert.match(html, /<s>old<\/s>/);
    assert.match(html, /<code>code<\/code>/);
    assert.match(html, /<a href="\/docs\/12"[^>]*>doc<\/a>/);
    assert.match(html, /<table><thead><tr><th><p>Tag<\/p><\/th><th><p>Spec<\/p><\/th><\/tr><\/thead><tbody><tr><td><p>P-101<\/p><\/td><td><p>Pump A \| Standby<\/p><\/td><\/tr><\/tbody><\/table>/);
    assert.match(html, /<ul><li><p>Item 1<\/p><\/li><li><p>Item 2<\/p><\/li><\/ul>/);
    assert.match(html, /<ol><li><p>First<\/p><\/li><li><p>Second<\/p><\/li><\/ol>/);
    assert.match(html, /<ul data-type="taskList">.*data-checked="true".*data-checked="false"/);
    assert.match(html, /<blockquote><p>Quoted line<\/p><\/blockquote>/);
    assert.match(html, /<pre><code class="language-ts">const x = a &lt; b &amp;&amp; c &gt; d;<\/code><\/pre>/);
    assert.match(html, /<hr>/);
  });

  it("escapes raw HTML and strips unsafe link/image protocols", () => {
    const md = "Hello <script>alert(1)</script> [xss](javascript:alert(1)) [ok](https://engdeck.example/spec)";
    const html = markdown.markdownToHtml(md);
    assert.equal(html.includes("<script>"), false);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.equal(html.includes("javascript:"), false);
    assert.match(html, /<a href="https:\/\/engdeck\.example\/spec"/);

    const docWithBadImg = {
      type: "doc",
      content: [
        { type: "image", attrs: { src: "javascript:alert(1)", alt: "bad" } },
        { type: "image", attrs: { src: "mailto:a@b.com", alt: "bad2" } },
        { type: "image", attrs: { src: "/api/v1/attachments/1", alt: 'img"quote' } },
      ],
    };
    const imgHtml = markdown.tiptapToHtml(docWithBadImg);
    assert.equal(imgHtml.includes("javascript:"), false);
    assert.equal(imgHtml.includes("mailto:"), false);
    assert.equal(imgHtml, '<img src="/api/v1/attachments/1" alt="img&quot;quote">');
  });
});

describe("Tier 1 - SourceRef & input schemas", () => {
  it("validates SourceRef kinds and rejects unsafe URLs", () => {
    const valid = tasks.sourceRefInput.safeParse({
      kind: "email",
      subject: "RFQ-2026-04 Electrical Cable Sizing",
      sender: "vendor@example.com",
      date: "2026-12-01",
      ref: "MSG-991",
      url: "https://mail.example.com/threads/991",
    });
    assert.equal(valid.success, true);

    assert.equal(tasks.sourceRefInput.safeParse({ kind: "unknown" }).success, false);
    assert.equal(
      tasks.sourceRefInput.safeParse({ kind: "rfq", url: "javascript:alert(1)" }).success,
      false,
    );
  });

  it("validates task, follow-up batch, and search schemas with Tier 1 fields", () => {
    const ct = tasks.createTaskInput.safeParse({
      projectId: 1,
      title: "Check MV cable derating",
      description: "| Core | Amps |\n| --- | --- |\n| 3x185 | 310 |",
      descriptionFormat: "markdown",
      discipline: "electrical",
      idempotencyKey: "email-msg-100",
      sourceRef: { kind: "email", subject: "MV Cable Sizing" },
    });
    assert.equal(ct.success, true);

    const batch = followUps.batchFollowUpsInput.safeParse({
      items: [
        {
          task: "ENG-12",
          summary: "Received vendor reply",
          detail: "Confirmed armor type AWA.",
          idempotencyKey: "fu-100",
          sourceRef: { kind: "meeting", subject: "Weekly Vendor Sync" },
        },
      ],
    });
    assert.equal(batch.success, true);

    const emptyBatch = followUps.batchFollowUpsInput.safeParse({ items: [] });
    assert.equal(emptyBatch.success, false);

    const sq = search.searchQuery.safeParse({
      q: "transformer",
      project: "ENG",
      discipline: "",
      docStatus: "effective",
      docNo: "SPEC-001",
    });
    assert.equal(sq.success, true);
    if (sq.success) assert.equal(sq.data.discipline, undefined);
  });
});

describe("Tier 1 - lastUsedAt throttle", () => {
  it("throttles repeated key hits within TTL and bounds map size", () => {
    const throttle = auth.createLastUsedThrottle(300_000, 3);
    const t0 = 1_700_000_000_000;
    assert.equal(throttle.shouldUpdate(1, t0), true);
    assert.equal(throttle.shouldUpdate(1, t0 + 60_000), false);
    assert.equal(throttle.shouldUpdate(1, t0 + 300_000), true);

    assert.equal(throttle.shouldUpdate(2, t0 + 300_001), true);
    assert.equal(throttle.shouldUpdate(3, t0 + 300_002), true);
    assert.equal(throttle.size(), 3);
    // Adding 4th entry when all 3 are fresh evicts oldest (key 1), keeping size <= 3.
    assert.equal(throttle.shouldUpdate(4, t0 + 300_003), true);
    assert.equal(throttle.size(), 3);
    // Key 1 was evicted so it updates again when touched.
    assert.equal(throttle.shouldUpdate(1, t0 + 300_004), true);
  });
});

describe("Tier 1 - project context maxChars & optimistic concurrency", () => {
  it("trims project context cleanly to fit maxChars budget", () => {
    const bigContext: DocsMod.ProjectContextResult = {
      project: {
        id: 1,
        key: "ENG",
        name: "Engineering Demo",
        description: "Short project description",
        status: "active",
        owner: "Alice (@alice)",
        startDate: null,
        endDate: null,
        stats: { total: 10, done: 2, overdue: 1, members: 4 },
      },
      pinnedDocs: [
        {
          id: 1,
          docNo: "ENG-BRIEF-001",
          title: "Project Brief",
          docType: "brief",
          discipline: "general",
          revision: "Rev 0",
          docStatus: "effective",
          sourceParty: null,
          effectiveDate: null,
          aiPolicy: "editable",
          updatedAt: new Date("2026-12-01T00:00:00Z"),
          markdown: "A".repeat(4000),
        },
      ],
      recentDocs: Array.from({ length: 10 }, (_, i) => ({
        id: i + 10,
        docNo: `ENG-DOC-${i}`,
        title: `Recent Document ${i}`,
        docType: "archive",
        discipline: "electrical",
        revision: "Rev 0",
        docStatus: "effective",
        pinnedForAi: false,
        aiPolicy: "editable",
        updatedAt: new Date("2026-12-01T00:00:00Z"),
      })),
      openTasks: Array.from({ length: 10 }, (_, i) => ({
        id: i + 1,
        key: `ENG-${i + 1}`,
        title: `Open Task ${i + 1}`,
        status: { key: "todo", name: "To Do", category: "todo" },
        priority: { key: "high", name: "High", level: 3 },
        discipline: "electrical",
        assignee: null,
        parentKey: null,
        dueDate: "2026-12-05",
        nextFollowUpDate: null,
        waitingOn: null,
        isOverdue: false,
      })),
    };

    const untruncated = docs.applyContextCharBudget(bigContext, 100_000);
    assert.equal(untruncated.truncated, undefined);

    const trimmed = docs.applyContextCharBudget(bigContext, 1200);
    assert.equal(trimmed.truncated, true);
    assert.equal(JSON.stringify(trimmed).length <= 1200, true);
    assert.equal(trimmed.project.key, "ENG");
  });

  it("throws 409 conflict when expectedUpdatedAt does not match", () => {
    const actual = new Date("2026-12-02T10:00:00.123Z");
    assert.doesNotThrow(() => tasks.assertExpectedUpdatedAt(actual, "2026-12-02T10:00:00.123Z"));

    assert.throws(
      () => tasks.assertExpectedUpdatedAt(actual, "2026-12-02T10:00:01.000Z"),
      (err: unknown) => err instanceof errors.ApiError && err.code === "conflict" && err.status === 409,
    );
    assert.throws(
      () => tasks.assertExpectedUpdatedAt(actual, "not-a-date"),
      (err: unknown) => err instanceof errors.ApiError && err.code === "conflict" && err.status === 409,
    );
  });
});
