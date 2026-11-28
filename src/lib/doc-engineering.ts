export const DOC_TYPES = [
  "brief",
  "baseline",
  "tq_rfi",
  "co_claim",
  "vendor_vdr",
  "mom",
  "lesson",
  "archive",
] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const DOC_DISCIPLINES = [
  "general",
  "process",
  "piping",
  "mechanical",
  "electrical",
  "instrument",
  "hvac",
  "civil_steel",
  "procurement",
] as const;
export type BuiltinDocDiscipline = (typeof DOC_DISCIPLINES)[number];
export type DocDiscipline = string;

export const DISCIPLINE_CODE_RE = /^[a-z][a-z0-9_]{0,31}$/;

export type DisciplineOption = {
  id: number;
  code: string;
  name: string;
  nameEn: string | null;
  description: string | null;
  sortOrder: number;
  isSystem: boolean;
  isActive: boolean;
};

export const DEFAULT_DISCIPLINE_DEFS = [
  { code: "general", name: "综合/管理", nameEn: "General", description: "跨专业综合管理、项目统筹与通用工程规范", sortOrder: 0 },
  { code: "process", name: "工艺", nameEn: "Process", description: "工艺流程、PFD/P&ID、物料平衡与工艺设计规范", sortOrder: 10 },
  { code: "piping", name: "管道", nameEn: "Piping", description: "管道布置、配管规格、应力分析与材料等级", sortOrder: 20 },
  { code: "mechanical", name: "机械", nameEn: "Mechanical", description: "动静设备、压力容器、机泵与机械包技术资料", sortOrder: 30 },
  { code: "electrical", name: "电气", nameEn: "Electrical", description: "供配电、单线图、电缆选型、防雷接地与电气规范", sortOrder: 40 },
  { code: "instrument", name: "仪控", nameEn: "Instrument", description: "仪表选型、DCS/SIS 控制逻辑、IO 清单与自控标准", sortOrder: 50 },
  { code: "hvac", name: "暖通", nameEn: "HVAC", description: "暖通空调、通风防排烟、热负荷计算与设备包", sortOrder: 60 },
  { code: "civil_steel", name: "土建钢结构", nameEn: "Civil & Steel", description: "土建基础、管廊钢结构、建构筑物与结构规范", sortOrder: 70 },
  { code: "procurement", name: "采购商务", nameEn: "Procurement", description: "采购包策略、商务合同、供应商评估与索赔变更经验", sortOrder: 80 },
] as const;

export function formatDisciplineLabel(
  d: Pick<DisciplineOption, "code" | "name" | "nameEn">,
  locale: string,
): string {
  if (locale.toLowerCase().startsWith("en")) {
    return d.nameEn?.trim() || d.name || d.code;
  }
  return d.name || d.nameEn?.trim() || d.code;
}

export function resolveDisciplineLabel(
  code: string | null | undefined,
  disciplines: Pick<DisciplineOption, "code" | "name" | "nameEn">[],
  locale: string,
): string {
  if (!code) return "";
  const hit = disciplines.find((d) => d.code === code);
  return hit ? formatDisciplineLabel(hit, locale) : code;
}

export function selectableDisciplines<T extends { code: string; isActive: boolean }>(
  all: T[],
  currentCode?: string | null,
): T[] {
  return all.filter((d) => d.isActive || (!!currentCode && d.code === currentCode));
}

export const DOC_STATUSES = ["draft", "review", "effective", "superseded"] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];

export const DOC_AI_POLICIES = ["read_only", "append_only", "editable"] as const;
export type DocAiPolicy = (typeof DOC_AI_POLICIES)[number];

export const ENGINEERING_DISCIPLINE_SPACES = [
  { code: "process" as const, name: "工艺 Process", description: "工艺流程、PFD/P&ID、物料平衡与工艺设计规范", sortOrder: 10 },
  { code: "piping" as const, name: "管道 Piping", description: "管道布置、配管规格、应力分析与材料等级", sortOrder: 20 },
  { code: "mechanical" as const, name: "机械 Mechanical", description: "动静设备、压力容器、机泵与机械包技术资料", sortOrder: 30 },
  { code: "electrical" as const, name: "电气 Electrical", description: "供配电、单线图、电缆选型、防雷接地与电气规范", sortOrder: 40 },
  { code: "instrument" as const, name: "仪控 Instrument", description: "仪表选型、DCS/SIS 控制逻辑、IO 清单与自控标准", sortOrder: 50 },
  { code: "hvac" as const, name: "暖通 HVAC", description: "暖通空调、通风防排烟、热负荷计算与设备包", sortOrder: 60 },
  { code: "civil_steel" as const, name: "土建钢结构 Civil & Steel", description: "土建基础、管廊钢结构、建构筑物与结构规范", sortOrder: 70 },
  { code: "procurement" as const, name: "采购商务 Procurement", description: "采购包策略、商务合同、供应商评估与索赔变更经验", sortOrder: 80 },
] as const;

export const DOC_TEMPLATE_KEYS = ["blank", "brief", "wiki_index", "lint_schema", "wiki_log", "tq_rfi", "co_claim", "vendor_vdr", "mom"] as const;
export type DocTemplateKey = (typeof DOC_TEMPLATE_KEYS)[number];

export type DocTemplateDef = {
  key: DocTemplateKey;
  docType: DocType | null;
  docStatus: DocStatus;
  aiPolicy: DocAiPolicy;
  pinnedForAi: boolean;
  defaultTitle: string;
  markdown: string;
};

export const DOC_TEMPLATES: Record<DocTemplateKey, DocTemplateDef> = {
  blank: {
    key: "blank",
    docType: null,
    docStatus: "draft",
    aiPolicy: "editable",
    pinnedForAi: false,
    defaultTitle: "",
    markdown: "",
  },
  brief: {
    key: "brief",
    docType: "brief",
    docStatus: "effective",
    aiPolicy: "append_only",
    pinnedForAi: true,
    defaultTitle: "项目背景卡",
    markdown: [
      "## 1. 项目概况与合同边界",
      "",
      "| 项目要素 | 内容 |",
      "| --- | --- |",
      "| 业主 / 总包方 | |",
      "| 合同范围与交付边界 | |",
      "| 执行标准与规范基准 | |",
      "| 关键里程碑日期 | |",
      "",
      "## 2. 关键接口方与联系人",
      "",
      "| 角色 / 专业 | 单位 | 联系人 | 联系方式 / 备注 |",
      "| --- | --- | --- | --- |",
      "| 业主代表 | | | |",
      "| 设计接口 | | | |",
      "| 关键供应商 | | | |",
      "",
      "## 3. 当前基线与重大风险",
      "",
      "- 基线前提：",
      "- 主要约束与风险：",
      "",
      "## 4. AI 阅读与协同指引",
      "",
      "- 本页已置顶为项目 AI 背景页，Agent 在分析任务、编写澄清或变更前应优先阅读。",
      "- 新增阶段性背景更新请使用追加模式（append_doc）并注明日期与来源。",
    ].join("\n"),
  },
  tq_rfi: {
    key: "tq_rfi",
    docType: "tq_rfi",
    docStatus: "draft",
    aiPolicy: "editable",
    pinnedForAi: false,
    defaultTitle: "TQ/RFI 技术澄清单",
    markdown: [
      "## 1. 澄清基本信息",
      "",
      "| 字段 | 内容 |",
      "| --- | --- |",
      "| TQ / RFI 编号 | |",
      "| 涉及专业 / 位号 / 图纸号 | |",
      "| 提问方 / 回复方 | |",
      "| 提出日期 / 期望回复日期 | |",
      "",
      "## 2. 问题背景与规范依据",
      "",
      "- 冲突或不清之处：",
      "- 合同 / 规范条款引用：",
      "",
      "## 3. 建议方案与影响评估",
      "",
      "- 我方建议方案：",
      "- 对费用 / 工期 / 接口的影响：",
      "",
      "## 4. 业主 / 设计回复与关闭依据",
      "",
      "- 正式回复摘要：",
      "- 关联邮件 / 附件编号：",
    ].join("\n"),
  },
  co_claim: {
    key: "co_claim",
    docType: "co_claim",
    docStatus: "draft",
    aiPolicy: "append_only",
    pinnedForAi: false,
    defaultTitle: "变更 CO / 索赔档案",
    markdown: [
      "## 1. 变更概况",
      "",
      "| 字段 | 内容 |",
      "| --- | --- |",
      "| CO / COR 编号 | |",
      "| 变更来源与触发原因 | |",
      "| 费用影响评估 | |",
      "| 工期影响评估 | |",
      "| 当前审批阶段 | |",
      "",
      "## 2. 技术范围变化对比",
      "",
      "| 项次 | 原合同基线 | 变更后要求 | 涉及专业 |",
      "| --- | --- | --- | --- |",
      "| 1 | | | |",
      "",
      "## 3. 时间线与往来函件索引",
      "",
      "| 日期 | 发件方 / 收件方 | 函件 / 邮件主题 | 关键结论 |",
      "| --- | --- | --- | --- |",
      "| | | | |",
      "",
      "## 4. 待关闭事项",
      "",
      "- [ ] 补充技术澄清与工程量核对",
      "- [ ] 确认商务报价与审批签字",
    ].join("\n"),
  },
  vendor_vdr: {
    key: "vendor_vdr",
    docType: "vendor_vdr",
    docStatus: "review",
    aiPolicy: "editable",
    pinnedForAi: false,
    defaultTitle: "供应商资料评审纪要 (VDR/MAR)",
    markdown: [
      "## 1. 采购包与供应商信息",
      "",
      "| 字段 | 内容 |",
      "| --- | --- |",
      "| 采购包号 / 设备名称 | |",
      "| 供应商名称 | |",
      "| 资料版次与提交日期 | |",
      "| 评审结论代码 (Code 1/2/3/4) | |",
      "",
      "## 2. 审查意见清单 (Comment Sheet)",
      "",
      "| 序号 | 图纸 / 文件号 | 审查意见 | 专业 | 关闭状态 |",
      "| --- | --- | --- | --- | --- |",
      "| 1 | | | | Open |",
      "",
      "## 3. 偏差与后续行动",
      "",
      "- [ ] 跟踪供应商按评审意见升版重提",
    ].join("\n"),
  },
  mom: {
    key: "mom",
    docType: "mom",
    docStatus: "effective",
    aiPolicy: "append_only",
    pinnedForAi: false,
    defaultTitle: "会议纪要 (MOM)",
    markdown: [
      "## 1. 会议信息",
      "",
      "| 字段 | 内容 |",
      "| --- | --- |",
      "| 会议主题 | |",
      "| 时间 / 地点 | |",
      "| 参会方与人员 | |",
      "| 记录人 | |",
      "",
      "## 2. 讨论要点与达成决议",
      "",
      "1. ",
      "",
      "## 3. 行动项 (Action Items)",
      "",
      "| 序号 | 行动内容 | 责任方 / 负责人 | 截止日期 | 状态 |",
      "| --- | --- | --- | --- | --- |",
      "| 1 | | | | Open |",
    ].join("\n"),
  },
  wiki_index: {
    key: "wiki_index",
    docType: "brief",
    docStatus: "effective",
    aiPolicy: "editable",
    pinnedForAi: true,
    defaultTitle: "知识库总索引",
    markdown: [
      "## 1. 项目专题页索引",
      "",
      "| 目录 / 专题 | 文档链接 (`/docs/<id>`) | 文件号 | 责任人 | 一句话摘要 |",
      "| --- | --- | --- | --- | --- |",
      "| 00-项目背景与接口 | | | | 项目概况、接口矩阵与总索引 |",
      "| 01-合同规范与基线决策 | | | | 现行有效基线与规范清单 |",
      "| 02-技术澄清与变更 | | | | TQ / RFI / CO / COR 专题档案 |",
      "| 03-供应商资料与采购包 | | | | VDR / MAR 评审与偏差清单 |",
      "| 04-会议纪要与历史归档 | | | | 例会 MOM、历史归档与巡检日志 |",
      "",
      "## 2. 使用约定",
      "",
      "- 新增或更新重要专题页后，在正文中使用 `/docs/<文档ID>` 互链，系统会自动生成页面底部的「反向引用」。",
      "- 本页建议保持精简索引，不在本页粘贴大段历史邮件原文。",
    ].join("\n"),
  },
  lint_schema: {
    key: "lint_schema",
    docType: "baseline",
    docStatus: "effective",
    aiPolicy: "read_only",
    pinnedForAi: false,
    defaultTitle: "知识库巡检规则",
    markdown: [
      "## 1. 巡检范围（工程师勾选生效，AI 仅按已勾选项目执行）",
      "",
      "- [x] 对照项目任务最新跟进记录，排查专题页中过时或前后矛盾的表述",
      "- [x] 识别已关闭且包含关键往来/决定的任务，提示是否需要归档或追加至专题页",
      "- [x] 检查「AI 背景置顶」页面是否膨胀（建议单项目不超过 3 篇、单篇不超过 4000 字）",
      "- [x] 检查是否仍在引用已作废（superseded）文档，或存在长期未复核草稿",
      "",
      "## 2. 写入与修改约束（不可越权）",
      "",
      "- [x] **严禁直接改写或覆盖 `effective` 有效基线正文与文控状态**",
      "- [x] 默认输出策略：只生成巡检报告；若用户要求留痕，仅用 `append_doc` 写入《知识库维护与巡检日志》",
      "- [ ] 如发现需修订的内容，新建一条 `docStatus = draft` 的待确认草稿并附上依据任务 `KEY-N`",
      "",
      "## 3. 项目补充规则（人工填写）",
      "",
      "- 重点关注的采购包 / 变更编号：",
    ].join("\n"),
  },
  wiki_log: {
    key: "wiki_log",
    docType: "archive",
    docStatus: "effective",
    aiPolicy: "append_only",
    pinnedForAi: false,
    defaultTitle: "知识库维护与巡检日志",
    markdown: [
      "## 1. 日志说明",
      "",
      "- 本页用于按时间顺序追加记录任务结项沉淀（Ingest）与知识库健康巡检（Lint）摘要。",
      "- AI 权限为 `append_only`（仅追加），禁止修改或删除已有历史条目。",
      "",
      "## 2. 维护与巡检流水",
      "",
      "| 日期 | 类型 | 执行方 | 摘要与关联文档/任务 |",
      "| --- | --- | --- | --- |",
    ].join("\n"),
  },
};

export type ProjectSkeletonFolder = {
  title: string;
  docType: DocType;
  docStatus: DocStatus;
  aiPolicy: DocAiPolicy;
  sortOrder: number;
  summaryMarkdown: string;
};

export const PROJECT_DOC_SKELETON: ProjectSkeletonFolder[] = [
  {
    title: "00-项目背景与接口",
    docType: "brief",
    docStatus: "effective",
    aiPolicy: "append_only",
    sortOrder: 10,
    summaryMarkdown: "本目录存放项目背景卡、组织接口矩阵及 AI 必读背景文档。",
  },
  {
    title: "01-合同规范与基线决策",
    docType: "baseline",
    docStatus: "effective",
    aiPolicy: "read_only",
    sortOrder: 20,
    summaryMarkdown: "本目录存放合同范围基线、有效规范清单与重大技术/商务基线决策。",
  },
  {
    title: "02-技术澄清（TQ/RFI）与变更（CO）",
    docType: "co_claim",
    docStatus: "effective",
    aiPolicy: "append_only",
    sortOrder: 30,
    summaryMarkdown: "本目录存放技术澄清（TQ/RFI）、设计变更与工程索赔（CO/COR）档案。",
  },
  {
    title: "03-供应商资料（VDR/MAR）与采购包",
    docType: "vendor_vdr",
    docStatus: "effective",
    aiPolicy: "editable",
    sortOrder: 40,
    summaryMarkdown: "本目录存放各采购包规格书、供应商资料评审记录（VDR/MAR）与技术偏差表。",
  },
  {
    title: "04-会议纪要（MOM）与历史归档",
    docType: "mom",
    docStatus: "effective",
    aiPolicy: "append_only",
    sortOrder: 50,
    summaryMarkdown: "本目录存放项目例会纪要（MOM）、邮件时间线归档及经验教训沉淀。",
  },
];

function escapeMdTableCell(value: string): string {
  return value.replace(/\r?\n+/g, " ").replace(/\|/g, "\\|").trim();
}

export function buildProjectBriefMarkdown(project: {
  key: string;
  name: string;
  description?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}) {
  const dateRange = [project.startDate, project.endDate].filter(Boolean).join(" ~ ") || "待补充";
  return [
    `## 1. 项目概况（${project.key}）`,
    "",
    "| 项目要素 | 内容 |",
    "| --- | --- |",
    `| 项目编号 | ${escapeMdTableCell(project.key)} |`,
    `| 项目名称 | ${escapeMdTableCell(project.name)} |`,
    `| 项目周期 | ${escapeMdTableCell(dateRange)} |`,
    `| 业主 / 合同范围 | ${escapeMdTableCell(project.description?.trim() || "待补充")} |`,
    "",
    "## 2. 关键接口方与联系人",
    "",
    "| 角色 / 专业 | 单位 | 联系人 | 备注 |",
    "| --- | --- | --- | --- |",
    "| 业主接口 | | | |",
    "| 设计 / 顾问 | | | |",
    "| 主要供应商 | | | |",
    "",
    "## 3. 当前基线与重点风险",
    "",
    "- 关键基线前提：",
    "- 当前风险与待决项：",
    "",
    "## 4. AI 协同指引",
    "",
    "- 本页已标记为「AI 背景置顶」，Agent 执行项目问答、任务跟进或文控起草前会优先加载此页。",
    "- 阶段性背景变更建议使用 `append_doc` 追加记录。",
  ].join("\n");
}

export function buildWikiIndexMarkdown(project: { key: string; name: string }, refs?: { briefDocId?: number | null; schemaDocId?: number | null; logDocId?: number | null }) {
  const linkCell = (id: number | null | undefined, label: string) => (id ? `[${label}](/docs/${id})` : label);
  return [
    `## 1. ${escapeMdTableCell(project.key)} 知识库总索引`,
    "",
    "| 类别 | 核心入口 | 文控定位 | AI 权限 |",
    "| --- | --- | --- | --- |",
    `| 项目背景 | ${linkCell(refs?.briefDocId, "项目背景卡")} | AI 背景置顶 | append_only |`,
    `| 巡检规则 (Schema) | ${linkCell(refs?.schemaDocId, "知识库巡检规则")} | 人工规则基准 | read_only |`,
    `| 维护与巡检日志 | ${linkCell(refs?.logDocId, "知识库维护与巡检日志")} | 时间顺序流水 | append_only |`,
    "",
    "## 2. 专题目录分布",
    "",
    "- `00-项目背景与接口`：项目背景卡、组织接口矩阵、总索引、巡检规则",
    "- `01-合同规范与基线决策`：仅放当前作为执行依据的「有效基线」（`baseline` + `effective`）",
    "- `02-技术澄清（TQ/RFI）与变更（CO）`：技术澄清与设计变更专题档案",
    "- `03-供应商资料（VDR/MAR）与采购包`：采购包规格与供应商评审记录",
    "- `04-会议纪要（MOM）与历史归档`：会议纪要、任务历史归档与巡检日志",
    "",
    "## 3. 维护提示",
    "",
    "- 在正文中用 `/docs/<文档ID>` 引用关联页面，详情页底部会自动展示「反向引用」。",
    "- 任务结项时优先选择「沉淀为文档 → 追加到已有专题页」，让专题页持续滚雪球更新。",
  ].join("\n");
}

export function buildWikiSchemaMarkdown(project: { key: string; name: string }) {
  return [
    `# ${escapeMdTableCell(project.key)} · ${escapeMdTableCell(project.name)} 知识库巡检规则`,
    "",
    DOC_TEMPLATES.lint_schema.markdown,
  ].join("\n");
}

export function buildWikiLogMarkdown(project: { key: string; name: string }) {
  return [
    `# ${escapeMdTableCell(project.key)} 知识库维护与巡检日志`,
    "",
    DOC_TEMPLATES.wiki_log.markdown,
  ].join("\n");
}

const DOC_REF_RE = /(?:https?:\/\/[^\s"'<>)]+)?\/docs\/(\d+)(?=$|[?#\/\s)"'\]>,.;:!])/gi;

function collectDocIdsFromText(text: string | null | undefined, out: Set<number>) {
  if (!text) return;
  DOC_REF_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = DOC_REF_RE.exec(text)) !== null) {
    const id = Number(m[1]);
    if (Number.isInteger(id) && id > 0) out.add(id);
  }
}

export function extractInternalDocIds(
  content: Record<string, unknown> | null | undefined,
  contentText?: string | null,
  selfDocId?: number,
): number[] {
  const out = new Set<number>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    const attrs = obj.attrs as Record<string, unknown> | undefined;
    if (attrs && typeof attrs.href === "string") {
      collectDocIdsFromText(attrs.href, out);
    }
    if (Array.isArray(obj.marks)) {
      for (const mark of obj.marks) {
        if (mark && typeof mark === "object") {
          const ma = (mark as Record<string, unknown>).attrs as Record<string, unknown> | undefined;
          if (ma && typeof ma.href === "string") collectDocIdsFromText(ma.href, out);
        }
      }
    }
    if (typeof obj.text === "string") {
      collectDocIdsFromText(obj.text, out);
    }
    if (Array.isArray(obj.content)) {
      for (const child of obj.content) walk(child);
    }
  };
  walk(content);
  collectDocIdsFromText(contentText, out);
  if (selfDocId) out.delete(selfDocId);
  return [...out].sort((a, b) => a - b);
}

export function recommendedFolderTitleForDocType(docType: DocType | null | undefined): string {
  switch (docType) {
    case "brief":
      return "00-项目背景与接口";
    case "baseline":
      return "01-合同规范与基线决策";
    case "tq_rfi":
    case "co_claim":
      return "02-技术澄清（TQ/RFI）与变更（CO）";
    case "vendor_vdr":
      return "03-供应商资料（VDR/MAR）与采购包";
    case "mom":
    case "lesson":
    case "archive":
    default:
      return "04-会议纪要（MOM）与历史归档";
  }
}

export function checkAiPolicyViolation(
  viaApiKey: boolean,
  aiPolicy: DocAiPolicy | string | null | undefined,
  operation: "update" | "append" | "delete" | "restore",
): string | null {
  if (!viaApiKey) return null;
  const policy = aiPolicy ?? "editable";
  if (policy === "read_only") {
    return "This document has aiPolicy=read_only; API keys and AI agents cannot modify or delete it.";
  }
  if (policy === "append_only" && operation !== "append") {
    return "This document has aiPolicy=append_only; API keys and AI agents can only append content via append_doc.";
  }
  return null;
}

export type DocHeading = {
  id: string;
  level: 1 | 2 | 3;
  text: string;
};

type GenericNode = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: GenericNode[];
};

function plainNodeText(node: GenericNode): string {
  if (node.type === "text") return node.text ?? "";
  return (node.content ?? []).map(plainNodeText).join("");
}

/** Extracts H1–H3 headings with deterministic anchor IDs matching RichTextView rendering. */
export function extractDocHeadings(doc: unknown): DocHeading[] {
  if (!doc || typeof doc !== "object") return [];
  const root = doc as GenericNode;
  const out: DocHeading[] = [];
  let idx = 0;
  const walk = (node: GenericNode) => {
    if (node.type === "heading") {
      const level = Math.min(3, Math.max(1, Number(node.attrs?.level ?? 1))) as 1 | 2 | 3;
      const text = plainNodeText(node).trim();
      if (text) {
        out.push({ id: `doc-h-${idx}`, level, text });
      }
      idx++;
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) walk(child);
    }
  };
  walk(root);
  return out;
}

/** Appends new TipTap nodes to an existing TipTap document without mutating inputs. */
export function appendTiptapNodes(
  existing: { type?: string; content?: GenericNode[] } | null | undefined,
  addedNodes: GenericNode[],
  opts?: { heading?: string | null; separator?: boolean },
): { type: "doc"; content: GenericNode[] } {
  const base = Array.isArray(existing?.content) ? [...existing.content] : [];
  const nonEmptyBase = base.filter(
    (n) => !(n.type === "paragraph" && (!n.content || n.content.length === 0)),
  );
  const next: GenericNode[] = [...base];
  if (nonEmptyBase.length > 0 && opts?.separator !== false) {
    next.push({ type: "horizontalRule" });
  }
  const headingText = opts?.heading?.trim();
  if (headingText) {
    next.push({
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: headingText }],
    });
  }
  next.push(...addedNodes);
  return { type: "doc", content: next.length ? next : [{ type: "paragraph" }] };
}

export function buildTaskDistillMarkdown(input: {
  key: string;
  title: string;
  statusName: string;
  typeName?: string | null;
  assigneeName?: string | null;
  reviewerName?: string | null;
  dueDate?: string | null;
  waitingOn?: string | null;
  nextAction?: string | null;
  descriptionText?: string | null;
  followUps?: { summary: string; detail: string | null; createdAt: string; authorName: string | null }[];
  closures?: { category: string; result: string; createdAt: string; actorName: string | null }[];
  attachments?: { filename: string }[];
  includeTitleHeading?: boolean;
}): string {
  const lines: string[] = [];
  if (input.includeTitleHeading !== false) {
    lines.push(`## 来源任务：${input.key} ${input.title}`, "");
  }
  lines.push(
    "| 字段 | 内容 |",
    "| --- | --- |",
    `| 任务编号 | [${escapeMdTableCell(input.key)}](/tasks/${encodeURIComponent(input.key)}) |`,
    `| 当前状态 | ${escapeMdTableCell(input.statusName)} |`,
    `| 任务类型 | ${escapeMdTableCell(input.typeName ?? "—")} |`,
    `| 负责人 / 确认人 | ${escapeMdTableCell(input.assigneeName ?? "未分配")} / ${escapeMdTableCell(input.reviewerName ?? "无")} |`,
    `| 截止日期 | ${escapeMdTableCell(input.dueDate ?? "—")} |`,
  );
  if (input.waitingOn) lines.push(`| 等待对象 | ${escapeMdTableCell(input.waitingOn)} |`);
  if (input.nextAction) lines.push(`| 下一步行动 | ${escapeMdTableCell(input.nextAction)} |`);
  lines.push("");

  if (input.descriptionText?.trim()) {
    lines.push("### 背景与说明", "", input.descriptionText.trim(), "");
  }

  if (input.closures?.length) {
    lines.push("### 关闭结论与依据", "");
    for (const c of input.closures) {
      lines.push(`- **${c.createdAt.slice(0, 10)}**（${c.actorName ?? "—"}）：${c.result.trim().replace(/\r?\n+/g, " ")}`);
    }
    lines.push("");
  }

  if (input.followUps?.length) {
    lines.push("### 关键跟进记录", "");
    for (const f of input.followUps.slice(0, 10)) {
      lines.push(`- **${f.createdAt.slice(0, 10)}**（${f.authorName ?? "—"}）${f.summary}`);
      if (f.detail?.trim()) {
        lines.push(`  - ${f.detail.trim().replace(/\n+/g, " ")}`);
      }
    }
    lines.push("");
  }

  if (input.attachments?.length) {
    lines.push("### 相关任务附件", "");
    for (const a of input.attachments) {
      lines.push(`- ${a.filename}`);
    }
    lines.push("");
  }

  return lines.join("\n").trim();
}
