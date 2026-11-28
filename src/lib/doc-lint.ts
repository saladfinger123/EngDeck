import type { DocStatus, DocType } from "./doc-engineering";

export const DOC_LINT_RULES = [
  "pinned_overflow",
  "duplicate_doc_no",
  "superseded_ref",
  "stale_draft",
  "missing_meta",
  "orphan_doc",
] as const;

export type DocLintRule = (typeof DOC_LINT_RULES)[number];
export type DocLintSeverity = "error" | "warn" | "info";

export type DocLintRef = {
  id: number;
  title: string | null;
  docStatus: DocStatus | null;
  deletedAt: Date | string | null;
};

export type DocLintCandidate = {
  id: number;
  title: string;
  parentId: number | null;
  docNo: string | null;
  docType: DocType | null;
  docStatus: DocStatus | null;
  pinnedForAi: boolean;
  updatedAt: Date | string;
  contentLength: number;
  hasChildren: boolean;
  linkedTaskCount: number;
  incomingLinkCount: number;
  linkedDocRefs: DocLintRef[];
};

export type DocLintIssue = {
  rule: DocLintRule;
  severity: DocLintSeverity;
  docId: number;
  docTitle: string;
  docNo: string | null;
  relatedDocId?: number;
  relatedDocTitle?: string | null;
  detail: string;
  params?: Record<string, string | number>;
};

const SKELETON_OR_SYSTEM_TITLES = new Set([
  "00-项目背景与接口",
  "01-合同规范与基线决策",
  "02-技术澄清（TQ/RFI）与变更（CO）",
  "03-供应商资料（VDR/MAR）与采购包",
  "04-会议纪要（MOM）与历史归档",
  "知识库总索引",
  "知识库巡检规则",
  "知识库维护与巡检日志",
]);

export type DocLintOptions = {
  staleDraftDays?: number;
  maxPinnedDocs?: number;
  maxPinnedChars?: number;
  rules?: DocLintRule[];
};

export type DocLintResult = {
  scannedDocs: number;
  thresholds: {
    staleDraftDays: number;
    maxPinnedDocs: number;
    maxPinnedChars: number;
  };
  summary: {
    totalIssues: number;
    error: number;
    warn: number;
    info: number;
    byRule: Record<DocLintRule, number>;
  };
  issues: DocLintIssue[];
};

function toTimeMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

export function evaluateProjectDocLint(
  candidates: DocLintCandidate[],
  opts?: DocLintOptions,
  now: Date = new Date(),
): DocLintResult {
  const staleDraftDays = opts?.staleDraftDays && opts.staleDraftDays > 0 ? opts.staleDraftDays : 14;
  const maxPinnedDocs = opts?.maxPinnedDocs && opts.maxPinnedDocs > 0 ? opts.maxPinnedDocs : 3;
  const maxPinnedChars = opts?.maxPinnedChars && opts.maxPinnedChars > 0 ? opts.maxPinnedChars : 4000;
  const activeRules = new Set<DocLintRule>(opts?.rules?.length ? opts.rules : DOC_LINT_RULES);

  const issues: DocLintIssue[] = [];
  const nowMs = now.getTime();
  const staleCutoffMs = staleDraftDays * 86_400_000;

  if (activeRules.has("pinned_overflow")) {
    const pinnedActive = candidates.filter((d) => d.pinnedForAi && d.docStatus !== "superseded");
    if (pinnedActive.length > maxPinnedDocs) {
      for (const d of pinnedActive.slice(maxPinnedDocs)) {
        issues.push({
          rule: "pinned_overflow",
          severity: "warn",
          docId: d.id,
          docTitle: d.title,
          docNo: d.docNo,
          detail: `Pinned AI docs count is ${pinnedActive.length} (> ${maxPinnedDocs}).`,
          params: { kind: "count", count: pinnedActive.length, max: maxPinnedDocs },
        });
      }
    }
    for (const d of pinnedActive) {
      if (d.contentLength > maxPinnedChars) {
        issues.push({
          rule: "pinned_overflow",
          severity: "warn",
          docId: d.id,
          docTitle: d.title,
          docNo: d.docNo,
          detail: `Pinned AI doc body is ${d.contentLength} chars (> ${maxPinnedChars}).`,
          params: { kind: "length", length: d.contentLength, max: maxPinnedChars },
        });
      }
    }
  }

  if (activeRules.has("duplicate_doc_no")) {
    const byDocNo = new Map<string, DocLintCandidate[]>();
    for (const d of candidates) {
      if (d.docStatus !== "effective") continue;
      const key = d.docNo?.trim().toUpperCase();
      if (!key) continue;
      const list = byDocNo.get(key) ?? [];
      list.push(d);
      byDocNo.set(key, list);
    }
    for (const [docNoKey, list] of byDocNo) {
      if (list.length <= 1) continue;
      for (const d of list) {
        issues.push({
          rule: "duplicate_doc_no",
          severity: "error",
          docId: d.id,
          docTitle: d.title,
          docNo: d.docNo,
          detail: `Duplicate effective docNo "${docNoKey}" shared across ${list.length} documents.`,
          params: { docNo: docNoKey, count: list.length },
        });
      }
    }
  }

  if (activeRules.has("superseded_ref")) {
    for (const d of candidates) {
      if (d.docStatus === "superseded") continue;
      for (const ref of d.linkedDocRefs) {
        if (ref.deletedAt || ref.docStatus === "superseded") {
          issues.push({
            rule: "superseded_ref",
            severity: "error",
            docId: d.id,
            docTitle: d.title,
            docNo: d.docNo,
            relatedDocId: ref.id,
            relatedDocTitle: ref.title,
            detail: ref.deletedAt
              ? `Links to deleted doc #${ref.id}.`
              : `Links to superseded doc #${ref.id} (${ref.title ?? ""}).`,
            params: { targetId: ref.id, targetTitle: ref.title ?? "", deleted: ref.deletedAt ? 1 : 0 },
          });
        }
      }
    }
  }

  if (activeRules.has("stale_draft")) {
    for (const d of candidates) {
      if (d.docStatus !== "draft") continue;
      const ageMs = nowMs - toTimeMs(d.updatedAt);
      if (ageMs > staleCutoffMs) {
        const ageDays = Math.floor(ageMs / 86_400_000);
        issues.push({
          rule: "stale_draft",
          severity: "warn",
          docId: d.id,
          docTitle: d.title,
          docNo: d.docNo,
          detail: `Draft untouched for ${ageDays} days (> ${staleDraftDays} days).`,
          params: { days: ageDays, maxDays: staleDraftDays },
        });
      }
    }
  }

  if (activeRules.has("missing_meta")) {
    for (const d of candidates) {
      if (d.docStatus === "effective" && !d.docType) {
        issues.push({
          rule: "missing_meta",
          severity: "info",
          docId: d.id,
          docTitle: d.title,
          docNo: d.docNo,
          detail: "Effective document is missing docType classification.",
        });
      }
    }
  }

  if (activeRules.has("orphan_doc")) {
    for (const d of candidates) {
      if (d.docStatus === "superseded") continue;
      if (d.pinnedForAi) continue;
      if (SKELETON_OR_SYSTEM_TITLES.has(d.title.trim())) continue;
      if (d.docNo && /-(INDEX|SCHEMA|LOG)-001$/i.test(d.docNo.trim())) continue;
      if (!d.hasChildren && d.linkedTaskCount === 0 && d.incomingLinkCount === 0) {
        issues.push({
          rule: "orphan_doc",
          severity: "info",
          docId: d.id,
          docTitle: d.title,
          docNo: d.docNo,
          detail: "No child pages, linked tasks, or incoming document backlinks.",
        });
      }
    }
  }

  const byRule = Object.fromEntries(DOC_LINT_RULES.map((r) => [r, 0])) as Record<DocLintRule, number>;
  let error = 0;
  let warn = 0;
  let info = 0;
  for (const issue of issues) {
    byRule[issue.rule]++;
    if (issue.severity === "error") error++;
    else if (issue.severity === "warn") warn++;
    else info++;
  }

  const sevOrder: Record<DocLintSeverity, number> = { error: 0, warn: 1, info: 2 };
  issues.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity] || a.docId - b.docId);

  return {
    scannedDocs: candidates.length,
    thresholds: { staleDraftDays, maxPinnedDocs, maxPinnedChars },
    summary: {
      totalIssues: issues.length,
      error,
      warn,
      info,
      byRule,
    },
    issues,
  };
}

export type CustomLintFocus = "conflicts" | "unarchived_done" | "pinned_bloat";
export type CustomLintOutputMode = "report_only" | "append_log" | "create_draft";

export function buildCustomLintPrompt(params: {
  projectKey: string;
  projectName?: string;
  checks: CustomLintFocus[];
  outputMode: CustomLintOutputMode;
  schemaDocId?: number | null;
  logDocId?: number | null;
  customNote?: string;
  locale?: string;
}): string {
  const isEn = params.locale?.startsWith("en");
  const proj = params.projectName ? `${params.projectKey} (${params.projectName})` : params.projectKey;
  const focusList = params.checks.length ? params.checks : (["conflicts"] as CustomLintFocus[]);

  if (isEn) {
    const focusLines = focusList.map((c) => {
      if (c === "conflicts") return "- Compare recent task follow-ups/closures against topic docs to flag outdated or contradicting statements.";
      if (c === "unarchived_done") return "- Find closed tasks with critical decisions/emails that have no linked archive or topic doc yet.";
      return "- Review `pinnedForAi` docs and flag overly long logs or redundant background sections that can be archived.";
    });
    const outLine =
      params.outputMode === "report_only"
        ? "- Output policy: **Report only** — do NOT modify or create any documents."
        : params.outputMode === "append_log"
          ? `- Output policy: Present the report in chat AND use \`append_doc\` on the maintenance log${params.logDocId ? ` (docId: ${params.logDocId})` : " (docTitle: 知识库维护与巡检日志)"} with today's summary. Never modify effective baseline docs.`
          : '- Output policy: Present the report in chat AND for suggested revisions create new `docStatus = "draft"` documents only. NEVER overwrite existing `effective` docs.';
    const steps = [
      `Run a read-only semantic knowledge base lint on EngDeck project ${proj}:`,
      `1. Call \`get_project_context(project="${params.projectKey}")\` and \`lint_project_docs(project="${params.projectKey}")\` first.`,
      params.schemaDocId
        ? `2. Read the project lint schema doc \`get_doc(docId=${params.schemaDocId})\` and follow checked rules strictly.`
        : "2. If a `知识库巡检规则` doc exists in the project, read it first and follow its checked rules.",
      "3. Check recent tasks with `search_tasks` + `list_task_follow_ups` and target docs with `get_doc` (including `backlinks`).",
      "Focus checks:",
      ...focusLines,
      outLine,
    ];
    if (params.customNote?.trim()) steps.push(`Extra instructions: ${params.customNote.trim()}`);
    return steps.join("\n");
  }

  const focusLines = focusList.map((c) => {
    if (c === "conflicts") return "- 对照近期任务最新跟进/结项记录与知识库专题页，列出过时或前后矛盾的内容（注明 `KEY-N` 与文档 `#ID`）。";
    if (c === "unarchived_done") return "- 排查已完成（done）且含重要往来结论、但尚未关联任何归档页或专题页的任务清单。";
    return "- 核查「AI 背景置顶」页面是否存在篇幅膨胀或重复内容，给出精简或外移建议。";
  });
  const outLine =
    params.outputMode === "report_only"
      ? "- 输出策略：**只输出巡检报告**，不要新增或修改任何知识库文档。"
      : params.outputMode === "append_log"
        ? `- 输出策略：先输出巡检报告，再用 \`append_doc\` 将本次巡检摘要追加到${params.logDocId ? `维护日志（docId: ${params.logDocId}）` : "项目内《知识库维护与巡检日志》"}；**严禁直接修改任何 effective 基线文档**。`
        : '- 输出策略：先输出巡检报告；若发现确需修订的页面，仅允许新建 `docStatus = "draft"` 的待确认草稿，**严禁覆盖现有 effective 文档**。';

  const steps = [
    `请对 EngDeck 项目 ${proj} 执行一次知识库语义巡检：`,
    `1. 先调用 \`get_project_context(project="${params.projectKey}")\` 与 \`lint_project_docs(project="${params.projectKey}")\` 获取置顶背景与结构告警。`,
    params.schemaDocId
      ? `2. 读取项目规则文档 \`get_doc(docId=${params.schemaDocId})\`（《知识库巡检规则》），严格按已勾选条款执行。`
      : "2. 若项目内存在《知识库巡检规则》，先调用 `get_doc` 读取并按已勾选条款执行。",
    "3. 用 `search_tasks` + `list_task_follow_ups` 抽查近期变更任务，用 `get_doc`（查看正文与 `backlinks` 反向引用）核对专题页。",
    "本次重点巡检：",
    ...focusLines,
    outLine,
  ];
  if (params.customNote?.trim()) steps.push(`补充要求：${params.customNote.trim()}`);
  return steps.join("\n");
}
