import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { DOC_TEMPLATE_KEYS, DOC_TEMPLATES, buildWikiIndexMarkdown, buildWikiLogMarkdown, buildWikiSchemaMarkdown, extractInternalDocIds } from "../src/lib/doc-engineering.ts";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { buildCustomLintPrompt, evaluateProjectDocLint, type DocLintCandidate } from "../src/lib/doc-lint.ts";

test("extractInternalDocIds collects unique valid refs from TipTap JSON and text, excluding self", () => {
  const content = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "See baseline",
            marks: [{ type: "link", attrs: { href: "/docs/42" } }],
          },
          { type: "text", text: " and https://engdeck.example.com/docs/99?tab=1#h2 plus /docs/7 and /docs/7" },
        ],
      },
    ],
  };
  const ids = extractInternalDocIds(content, "plain text ref /docs/105 and /docs/0 and /docs/42/revisions", 7);
  assert.deepEqual(ids, [42, 99, 105]);
});

test("DOC_TEMPLATES includes Wiki index, lint schema (read_only), and wiki log (append_only)", () => {
  assert.ok(DOC_TEMPLATE_KEYS.includes("wiki_index"));
  assert.ok(DOC_TEMPLATE_KEYS.includes("lint_schema"));
  assert.ok(DOC_TEMPLATE_KEYS.includes("wiki_log"));
  assert.equal(DOC_TEMPLATES.wiki_index.pinnedForAi, true);
  assert.equal(DOC_TEMPLATES.wiki_index.aiPolicy, "editable");
  assert.equal(DOC_TEMPLATES.lint_schema.docType, "baseline");
  assert.equal(DOC_TEMPLATES.lint_schema.aiPolicy, "read_only");
  assert.equal(DOC_TEMPLATES.wiki_log.aiPolicy, "append_only");
  assert.match(buildWikiIndexMarkdown({ key: "PJ", name: "Demo" }, { briefDocId: 10 }), /\/docs\/10/);
  assert.match(buildWikiSchemaMarkdown({ key: "PJ", name: "Demo" }), /effective/);
  assert.match(buildWikiLogMarkdown({ key: "PJ", name: "Demo" }), /append_only/);
});

test("evaluateProjectDocLint detects all 6 deterministic rules and supports rule filtering", () => {
  const now = new Date("2026-11-28T00:00:00Z");
  const docs: DocLintCandidate[] = [
    {
      id: 1,
      title: "Root",
      parentId: null,
      docNo: null,
      docType: "brief",
      docStatus: "effective",
      pinnedForAi: true,
      updatedAt: now,
      contentLength: 4500,
      hasChildren: true,
      linkedTaskCount: 0,
      incomingLinkCount: 0,
      linkedDocRefs: [],
    },
    {
      id: 2,
      title: "Pin2",
      parentId: 1,
      docNo: "PJ-01",
      docType: "baseline",
      docStatus: "effective",
      pinnedForAi: true,
      updatedAt: now,
      contentLength: 200,
      hasChildren: false,
      linkedTaskCount: 1,
      incomingLinkCount: 0,
      linkedDocRefs: [{ id: 9, title: "Old Rev", docStatus: "superseded", deletedAt: null }],
    },
    {
      id: 3,
      title: "Pin3",
      parentId: 1,
      docNo: "pj-01",
      docType: "baseline",
      docStatus: "effective",
      pinnedForAi: true,
      updatedAt: now,
      contentLength: 100,
      hasChildren: false,
      linkedTaskCount: 0,
      incomingLinkCount: 1,
      linkedDocRefs: [],
    },
    {
      id: 4,
      title: "Pin4",
      parentId: 1,
      docNo: "PJ-02",
      docType: "brief",
      docStatus: "effective",
      pinnedForAi: true,
      updatedAt: now,
      contentLength: 100,
      hasChildren: false,
      linkedTaskCount: 0,
      incomingLinkCount: 0,
      linkedDocRefs: [],
    },
    {
      id: 5,
      title: "Old Draft",
      parentId: 1,
      docNo: null,
      docType: null,
      docStatus: "draft",
      pinnedForAi: false,
      updatedAt: "2026-11-01T00:00:00Z",
      contentLength: 50,
      hasChildren: false,
      linkedTaskCount: 1,
      incomingLinkCount: 0,
      linkedDocRefs: [],
    },
    {
      id: 6,
      title: "Effective Missing Type",
      parentId: 1,
      docNo: null,
      docType: null,
      docStatus: "effective",
      pinnedForAi: false,
      updatedAt: now,
      contentLength: 50,
      hasChildren: false,
      linkedTaskCount: 1,
      incomingLinkCount: 0,
      linkedDocRefs: [],
    },
  ];

  const full = evaluateProjectDocLint(docs, undefined, now);
  assert.ok(full.summary.byRule.pinned_overflow >= 2);
  assert.equal(full.summary.byRule.duplicate_doc_no, 2);
  assert.equal(full.summary.byRule.superseded_ref, 1);
  assert.equal(full.summary.byRule.stale_draft, 1);
  assert.equal(full.summary.byRule.missing_meta, 1);
  assert.equal(full.summary.byRule.orphan_doc, 1);

  const onlySuperseded = evaluateProjectDocLint(docs, { rules: ["superseded_ref"] }, now);
  assert.equal(onlySuperseded.summary.totalIssues, 1);
  assert.equal(onlySuperseded.issues[0]?.docId, 2);
});

test("buildCustomLintPrompt renders zh and en instructions with safe output constraints", () => {
  const zh = buildCustomLintPrompt({
    projectKey: "PJ",
    checks: ["conflicts", "unarchived_done"],
    outputMode: "append_log",
    schemaDocId: 101,
    logDocId: 102,
  });
  assert.match(zh, /lint_project_docs\(project="PJ"\)/);
  assert.match(zh, /docId=101/);
  assert.match(zh, /docId: 102/);
  assert.match(zh, /严禁直接修改任何 effective 基线文档/);

  const en = buildCustomLintPrompt({
    projectKey: "PJ",
    checks: ["pinned_bloat"],
    outputMode: "create_draft",
    locale: "en",
  });
  assert.match(en, /NEVER overwrite existing `effective` docs/);
});
