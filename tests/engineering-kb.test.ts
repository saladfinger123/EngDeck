import { describe, it } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { markdownToTiptap, tiptapText, tiptapToMarkdown } from "../src/lib/markdown.ts";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { DOC_TEMPLATES, DOC_TEMPLATE_KEYS, PROJECT_DOC_SKELETON, appendTiptapNodes, buildProjectBriefMarkdown, buildTaskDistillMarkdown, checkAiPolicyViolation, extractDocHeadings, recommendedFolderTitleForDocType } from "../src/lib/doc-engineering.ts";
// @ts-expect-error Node --experimental-strip-types requires explicit .ts extension
import { parseHtmlToNodes, type HtmlElementNode } from "../src/components/rich-text/viewer-core.ts";

describe("Markdown <-> TipTap bidirectional table conversion", () => {
  it("parses GFM tables with inline marks, escaped pipes, and uneven columns and round-trips to Markdown", () => {
    const md = [
      "## 变更对照表",
      "",
      "| 编号 | 内容 | 状态 |",
      "| --- | :---: | ---: |",
      "| CO-01 | **新增** 管线 `A\\|B` | [详情](/tasks/PJ-1) |",
      "| CO-02 | 仅两列 |",
      "",
      "后续说明段落。",
    ].join("\n");

    const doc = markdownToTiptap(md);
    assert.equal(doc.type, "doc");
    assert.equal(doc.content[0].type, "heading");
    assert.equal(doc.content[1].type, "table");
    assert.equal(doc.content[2].type, "paragraph");

    const rows = doc.content[1].content ?? [];
    assert.equal(rows.length, 3);
    assert.equal(rows[0].content?.[0].type, "tableHeader");
    assert.equal(rows[1].content?.[0].type, "tableCell");
    // Uneven row is padded to 3 cells
    assert.equal(rows[2].content?.length, 3);

    const plain = tiptapText(doc);
    assert.ok(plain.includes("CO-01"));
    assert.ok(plain.includes("A|B"));
    assert.ok(plain.includes("后续说明段落。"));

    const roundTrip = tiptapToMarkdown(doc);
    assert.ok(roundTrip.includes("| 编号 | 内容 | 状态 |"));
    assert.ok(roundTrip.includes("| --- | --- | --- |"));
    assert.ok(roundTrip.includes("`A\\|B`"));
    assert.ok(roundTrip.includes("[详情](/tasks/PJ-1)"));
    assert.ok(roundTrip.includes("| CO-02 | 仅两列 |  |"));
  });

  it("sanitizes HTML tables safely while stripping events and invalid spans", () => {
    const html =
      '<table onclick="evil()"><thead><tr><th colspan="2" style="color:red">Header</th></tr></thead>' +
      '<tbody><tr><td rowspan="999">Big</td><td colspan="3">OK</td></tr></tbody></table>';
    const nodes = parseHtmlToNodes(html);
    assert.equal(nodes.length, 1);
    const table = nodes[0] as HtmlElementNode;
    assert.equal(table.tag, "table");
    assert.deepEqual(table.attrs, {});
    const thead = table.children[0] as HtmlElementNode;
    const th = (thead.children[0] as HtmlElementNode).children[0] as HtmlElementNode;
    assert.equal(th.attrs.colspan, "2");
    assert.equal(th.attrs.style, undefined);
    const tbody = table.children[1] as HtmlElementNode;
    const tr = tbody.children[0] as HtmlElementNode;
    const td1 = tr.children[0] as HtmlElementNode;
    const td2 = tr.children[1] as HtmlElementNode;
    assert.equal(td1.attrs.rowspan, undefined);
    assert.equal(td2.attrs.colspan, "3");
  });
});

describe("checkAiPolicyViolation", () => {
  it("never blocks human session actors regardless of aiPolicy", () => {
    for (const policy of ["read_only", "append_only", "editable"] as const) {
      for (const op of ["update", "append", "delete", "restore"] as const) {
        assert.equal(checkAiPolicyViolation(false, policy, op), null);
      }
    }
  });

  it("enforces read_only and append_only for API key / MCP actors", () => {
    assert.notEqual(checkAiPolicyViolation(true, "read_only", "update"), null);
    assert.notEqual(checkAiPolicyViolation(true, "read_only", "append"), null);
    assert.notEqual(checkAiPolicyViolation(true, "read_only", "delete"), null);
    assert.notEqual(checkAiPolicyViolation(true, "read_only", "restore"), null);

    assert.notEqual(checkAiPolicyViolation(true, "append_only", "update"), null);
    assert.notEqual(checkAiPolicyViolation(true, "append_only", "delete"), null);
    assert.notEqual(checkAiPolicyViolation(true, "append_only", "restore"), null);
    assert.equal(checkAiPolicyViolation(true, "append_only", "append"), null);

    for (const op of ["update", "append", "delete", "restore"] as const) {
      assert.equal(checkAiPolicyViolation(true, "editable", op), null);
    }
  });
});

describe("extractDocHeadings & appendTiptapNodes", () => {
  it("extracts H1-H3 headings with deterministic ids matching viewer index order", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Overview" }] },
        { type: "paragraph", content: [{ type: "text", text: "body" }] },
        { type: "heading", attrs: { level: 2 } }, // empty heading increments viewer counter
        { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Details" }] },
      ],
    };
    const headings = extractDocHeadings(doc);
    assert.deepEqual(headings, [
      { id: "doc-h-0", level: 1, text: "Overview" },
      { id: "doc-h-2", level: 3, text: "Details" },
    ]);
    assert.deepEqual(extractDocHeadings(null), []);
  });

  it("appends nodes immutably with separator only when existing doc is non-empty", () => {
    const added = markdownToTiptap("追加条目").content;
    const fromEmpty = appendTiptapNodes(null, added, { heading: "新增节" });
    assert.equal(fromEmpty.content[0].type, "heading");
    assert.equal(fromEmpty.content[1].type, "paragraph");

    const base = markdownToTiptap("已有内容");
    const baseLen = base.content.length;
    const merged = appendTiptapNodes(base, added, { heading: "2026-11-28 更新" });
    assert.equal(base.content.length, baseLen, "must not mutate original doc");
    assert.equal(merged.content[1].type, "horizontalRule");
    assert.equal(merged.content[2].type, "heading");
    assert.equal(merged.content[3].type, "paragraph");
  });
});

describe("Engineering templates, skeleton, and task distillation helpers", () => {
  it("provides valid Markdown templates and 5 skeleton folders", () => {
    assert.equal(PROJECT_DOC_SKELETON.length, 5);
    assert.equal(DOC_TEMPLATES.brief.pinnedForAi, true);
    assert.equal(DOC_TEMPLATES.brief.aiPolicy, "append_only");
    for (const key of DOC_TEMPLATE_KEYS) {
      const tpl = DOC_TEMPLATES[key];
      const parsed = markdownToTiptap(tpl.markdown);
      assert.equal(parsed.type, "doc");
      assert.ok(Array.isArray(parsed.content));
    }
    assert.equal(recommendedFolderTitleForDocType("tq_rfi"), "02-技术澄清（TQ/RFI）与变更（CO）");
    assert.equal(recommendedFolderTitleForDocType("vendor_vdr"), "03-供应商资料（VDR/MAR）与采购包");
    assert.equal(recommendedFolderTitleForDocType("baseline"), "01-合同规范与基线决策");
    assert.equal(recommendedFolderTitleForDocType("mom"), "04-会议纪要（MOM）与历史归档");
  });

  it("generates project brief and task distillation Markdown cleanly", () => {
    const brief = buildProjectBriefMarkdown({ key: "EPC01", name: "HVAC Package", description: "Vendor A HVAC scope" });
    assert.ok(brief.includes("EPC01"));
    assert.ok(brief.includes("Vendor A HVAC scope"));
    assert.equal(markdownToTiptap(brief).content.some((n) => n.type === "table"), true);

    const distilled = buildTaskDistillMarkdown({
      key: "PJ-1",
      title: "火炬变更报价确认",
      statusName: "已完成",
      assigneeName: "张伟",
      closures: [{ category: "done", result: "业主已批准 COR #019", createdAt: "2026-11-28T00:00:00.000Z", actorName: "管理员" }],
      followUps: [{ summary: "收到业主回复邮件", detail: "同意工期顺延 15 天", createdAt: "2026-11-27T00:00:00.000Z", authorName: "张伟" }],
      attachments: [{ filename: "CO-001-signed.pdf" }],
    });
    assert.ok(distilled.includes("[PJ-1](/tasks/PJ-1)"));
    assert.ok(distilled.includes("业主已批准 COR #019"));
    assert.ok(distilled.includes("CO-001-signed.pdf"));
    assert.equal(markdownToTiptap(distilled).content.some((n) => n.type === "table"), true);

    // Pipe and newline values must not split or break GFM table rows
    const tricky = buildTaskDistillMarkdown({
      key: "PJ-9",
      title: "Pipe | title",
      statusName: "In Progress",
      waitingOn: "Vendor A | Subcontractor B",
      nextAction: "Check A\nCheck B",
      closures: [{ category: "done", result: "Line 1\nLine 2", createdAt: "2026-11-28T00:00:00Z", actorName: "Admin" }],
      includeTitleHeading: false,
    });
    assert.equal(tricky.startsWith("## 来源任务"), false);
    const parsedTricky = markdownToTiptap(tricky);
    const tbl = parsedTricky.content.find((n) => n.type === "table");
    assert.ok(tbl && tbl.content && tbl.content.length === 8);
    assert.ok(tiptapText(tbl).includes("Vendor A | Subcontractor B"));
    assert.ok(tiptapText(tbl).includes("Check A Check B"));

    const trickyBrief = buildProjectBriefMarkdown({
      key: "EPC01",
      name: "HVAC | Package",
      description: "Scope line 1\nScope | line 2",
    });
    const briefTbl = markdownToTiptap(trickyBrief).content.find((n) => n.type === "table");
    assert.ok(briefTbl && briefTbl.content && briefTbl.content.length === 5);
    assert.ok(tiptapText(briefTbl).includes("Scope line 1 Scope | line 2"));
  });
});
