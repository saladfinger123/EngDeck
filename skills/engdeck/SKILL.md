---
name: engdeck
description: EngDeck 工程项目管理、知识库与原生 MCP 工作台的高效使用技巧与 AI 协同实践指南。涵盖每日催办与外部等待队列、KEY-N 任务全生命周期与主子任务 WBS 层级、工作流门禁与 WBS 模板、AI 任务去噪与规范化填写技巧、四视图与 Excel 批量往返、工程化知识库文控与 AI 上下文协议，以及通过 /api/mcp（支持 ?toolsets=、5 个原生 Prompt 与 3 个只读 Resource）或 mcp-bridge/engdeck-mcp.mjs 对接 AI Agent 的权限分级与操作规范（EngDeck usage, master/subtasks, WBS templates, workflow gates, engineering KB, AI task authoring, Excel round-trip, and MCP agent playbook）。
---

# EngDeck 使用与 AI 协同实践指南 (v1.7.0)

本指南面向使用 **EngDeck** 开展工程项目交付、跨外部方催办协同、主子任务拆解与 WBS 模板复用、工程文控知识库沉淀与 AI Agent 自动化协作的工程师与管理员。

---

## 1. 核心数据模型、字段分工与主/子任务 WBS

在 EngDeck 中，任务以 `<PROJECT_KEY>-<NUMBER>`（如 `PJ-12`）唯一标识。用好各字段与层级的语义边界，是保持台账清晰与多方协同的前提：

| 概念 | 职责定位 | 使用建议 |
| :--- | :--- | :--- |
| **主任务 / 子任务（WBS）** | 支持最多 **3 级**嵌套（主任务 → 子任务 → 孙任务）；子任务作为独立 `KEY-N` 可独立指派负责人、截止日、跟进记录与关闭证据 | 复杂变更/采购包用**主任务承载总览与 WBS**，把可独立关闭的执行动作拆为子任务；父单关闭不会自动级联关闭子任务 |
| **WBS 任务模板与周期触发** | 支持项目级与组织级 `task_templates`（含嵌套 `tempId`/`parentTempId`、相对偏移 `startOffsetDays`/`dueOffsetDays` 与可选 `daily`/`weekly`/`monthly` 定时触发） | 重复性审查/周例会/标准采购包沉淀为模板，在项目设置或通过 `list_task_templates` / `apply_task_template` 一键实例化 WBS 树 |
| **状态分类与工作流门禁** | 系统状态映射为 5 类：`todo` / `in_progress` / `review` / `done` / `cancelled`；项目可配置 `workflowRules`（`requireReviewerOnReview`、`requireEvidenceOnReview`、`requiredCustomFieldsByType`） | 状态流转以 `category` 判断闭环；开启门禁后，流转至 `review` 或 `done` 时服务端自动校验确认人、关闭证据与必填自定义字段 |
| **前置依赖延期风险** | 基于任务依赖图自动计算 `dependencyRisk`（`predecessor_overdue` / `predecessor_after_due` / `predecessor_after_start`） | 任务卡、时间线与依赖面板实时标出阻塞前置任务 `KEY-N`，优先解耦关键路径卡点 |
| **负责人 vs 确认人（Reviewer）** | 负责人推进执行；确认人负责交付物/结果复核 | 存在内部复核环节时务必指定 `reviewer`，任务将自动进入对方工作台「待确认」队列 |
| **工程专业与来源溯源** | `discipline`（专业编码，对齐系统专业字典）与 `sourceRef`（结构化来源：`kind` / `subject` / `sender` / `date` / `ref` / `url`） | 创建或跟进外部来往事项时附带 `discipline` 与 `sourceRef`，便于筛选检索与界面一键复制邮件主题溯源 |
| **结构化推进字段** | `nextAction`、`waitingOn`、`completionCriteria`、`waitingSince`、`nextFollowUpDate`、`externalPartyId` | 保持单句可执行动作；绑定 `externalPartyId` 时若未手填 `waitingOn` 会自动回填简称/名称，便于首页队列与催办清单聚合 |
| **外部方与等待 SLA** | 项目级 `external_parties`（含组织级共享档案）与 `waitingWarnDays`（默认 5 天）/ `waitingEscalateDays`（默认 10 天）阈值 | 在项目设置维护外部责任方联系人与 SLA 阈值，首页等待队列自动标出预警/升级状态并支持一键导出中英文催办清单 |
| **周起始日与项目汇总周报** | 项目可配置 `weekStartDay`（`1` 周一 / `0` 周日），周报支持单人填报与「项目汇总（Rollup）」 | 中东/沙特项目等周日至周四工作制可在项目设置设为 `0`（周日），`project_weekly_rollup` 与导出自动对齐该周边界 |
| **跟进记录（Follow-ups）** | 结构化推进日志（支持 Markdown 与 `sourceRef`），可同步刷新 `nextAction`、`waitingOn`、`nextFollowUpDate` | **工程进展与外部沟通纪要优先记在跟进记录，不要反复覆盖任务描述** |
| **关闭结果与证据（Closure）** | 任务进入 `done` 或 `cancelled` 时必填 `result`，可选挂接 `doc` / `attachment` / `url` 证据 | 拒绝“无结论直接关闭”；外部确认邮件、签字单或文档链接优先挂入 `evidence` |

---

## 2. 每日工程推进闭环与四视图技巧

### 2.1 工作台三大队列（早晨巡检顺序）
打开工作台首页（`/`）按以下顺序处理当天事项：
1. **今日/逾期应跟进**（`followUpQueue`）→ 直达 `/tasks?scope=all&followUp=due&sort=followUp`。优先处理 `nextFollowUpDate <= 今天` 的未关闭任务，处理完后更新下次跟进日期或结项。
2. **等待外部方**（`waitingQueue`）→ 直达 `/tasks?scope=all&waiting=true`。按 `waitingSince` 与项目 `waitingWarnDays` / `waitingEscalateDays` 计算等待天数与 SLA 等级（`normal` / `warn` / `escalate`，升级项优先排序），首页工具栏支持一键复制/下载中英文 **外部催办清单**（`get_external_chase_list`）。
3. **待确认**（`reviewQueue`）→ 集中复核同事或 Agent 提请确认的任务，核验结果与依据后关闭或退回修改；经 AI 批量预提交的提案则集中在 `/inbox`「AI 提案」Tab 审阅批复。

### 2.2 效率快捷键、侧边栏定制与全场景主/子任务视图
- **全局搜索（`Ctrl + K`）**：跨任务编号/标题/描述/跟进记录（命中时展示 `matchedFollowUp` 摘要）、项目与知识库文档（展示 `docNo`、`discipline`、`docStatus`）即时跳转；支持按项目、专业、文档状态与文件号筛选，输入精确 `KEY-N` 可直达目标任务。
- **侧边栏快捷定制与折叠**：左侧项目列表支持直接打开外观弹层，在线切换项目 **12 色调色板**（新建项目自动顺延未用色）与 **20 种工程图标**（`icon` 为空时自动展示 2 字符 Key 徽标）；工作区侧边栏支持折叠态持久化，并在进入 `/docs` 时独立管理文档目录树展开。
- **上下文感知「+ 新建任务」**：顶栏保留全局唯一 `+ 新建任务` 按钮；处于某项目页时默认预选该项目，可在弹窗中直接指定「所属主任务」与「工程专业（`discipline`）」。
- **任务列表（`/tasks` 与项目列表 Tab）**：
  - 项目列表默认开启层级视图（`?hierarchy=0` 可切为平铺），主任务行显示子任务进度胶囊 `done/total`（含逾期红点）及悬停快速 `+ 子任务`；全局 `/tasks` 支持按专业（`?discipline=...`）、层级（`?level=top|sub`）筛选与「树形分组」。
  - **已保存视图（Saved Views）与自定义列**：支持保存、切换、共享（项目管理员/全局管理员可设 `isShared`）与删除命名筛选视图，并在项目列表中自由勾选含自定义字段（`customFieldKeys`）在内的展示列；窄屏支持横向滚动且首列 `KEY-N` 粘性固定。
  - 批量操作栏支持将多选任务「设为子任务」或「提升为主任务」。
- **收件箱「AI 提案」队列（`/inbox`）**：按 `batchId` 分组展示 Agent 通过 `submit_proposal_batch` 暂存的待审提案，附带 `$tempId` 链式依赖徽标、字段变更 diff 与 Markdown 预览，支持单条 Approve/Reject 与整批 Apply All / Reject All。
- **看板（Board）**：默认以 **主任务卡片** 模式展示（点击卡片脚部 `done/total` 可原地展开子任务列表），当存在 `dependencyRisk.atRisk` 时卡片显示琥珀/红色前置延期警示徽标；可随时切换为 **展开全部**（平铺全部主/子任务，偏好保存在浏览器本地）。
- **时间线 / 日历（Timeline / Calendar）**：时间线按里程碑分组内保持父子缩进、叠加子任务汇总范围虚线框及依赖风险标识；日历右上角支持一键切换 **显示子任务**，子任务条带 `↳` 前缀提示父任务归属。
- **项目周报与「项目汇总（Project Rollup）」**：项目「周报」页提供「成员周报」与「项目汇总」双标签；汇总页按项目 `weekStartDay` 自动对齐周起止日，聚合完成/在办/逾期/等待/工时指标、分专业与分成员统计及风险清单，支持一键下载 Markdown 与 `.xlsx`。
- **移动端现场快捷操作栏（`md:hidden`）**：窄屏下在首页 `/` 底部固定提供「快速跟进 / 搜索 / 新建任务」按钮，在任务详情 `/tasks/[key]` 底部固定提供「直达跟进录入」与「拍照/附件上传」触发器（带安全区适配，不遮挡页面内容）。
- **任务详情页（`/tasks/<KEY>`）**：
  - 右侧明细支持「所属主任务」搜索切换与「工程专业」原地编辑；存在 `sourceRef` 时在详情与每条跟进记录卡片展示来源类型徽标（邮件/会议/RFQ/文档）、发件人/日期与一键复制主题按钮；依赖区块展示前置任务的 `dependencyRisk` 警示。
  - 子任务区块支持原地改状态、改负责人、取消父子关联（提升为主任务）或「关联已有任务」。
  - **删除保护**：删除含活跃子任务的主任务时，默认接口返回 `409 (has_subtasks)`；界面提供「将子任务提升为独立主任务（默认）」与「连同全部子任务一并删除」二选一。
  - **关闭提醒**：主任务仍有未完成子任务时，结项弹窗会提示不会自动关闭子任务。

### 2.3 Excel 批量往返（Key Upsert + 自定义字段）
- 列表导出 `.xlsx` 支持按 `Key`（`KEY-N`）、`Parent`（所属主任务）、`Discipline`（专业）、`Latest Progress`（最新进展）、空白 `New Follow-Up`（新增跟进）及单项目自定义字段 `<Name> [CF:<key>]` 完整往返（内置公式注入转义）。
- Excel 批量导入（`POST /api/v1/tasks/import`）支持 **Key Upsert**：`Key` 留空时新建任务；填写同项目活跃 `KEY-N` 时更新对应字段（并展示 `from -> to` 逐行 diff 预览，无差异标记为 `unchanged`；跨项目或不存在的 `KEY-N` 报 `task_not_found`）；非空 `New Follow-Up` 会自动追加一条跟进记录；选择项目后下载模板（`?project=...`）自动包含该项目的 `[CF:<key>]` 列，预检汇总返回 `created` / `updated` / `unchanged` / `followUpsAdded` / `errors`。

---

## 3. 工程项目落地实践与 AI 填写/去噪规范

### 3.1 无外部账号场景的「外部责任方」追踪与 SLA 催办
1. 在项目设置或组织级档案维护 `external_parties`（支持 `list_external_parties` / `upsert_external_party`），在任务中选择 `externalPartyId`（未填 `waitingOn` 时自动带出 `shortCode || name`），并设置 `waitingSince` 与 `nextFollowUpDate`。
2. 每次外部沟通纪要追加一条**跟进记录**，通过 `sourceRef` 与正文保留来源线索（主题 / 发件人 / 日期），避免来回重写任务描述。
3. 每日晨会或周例会直接调用 `get_external_chase_list` 或首页「外部催办清单」生成按外部方分组、带 `waitingWarnDays` / `waitingEscalateDays` SLA 分级的可复制中英文 Markdown 催办表；工程台账特有字段在「任务配置 → 自定义字段」按项目维护并支持 Excel `[CF:<key>]` 往返。

### 3.2 AI 任务卡片去噪与规范化填写红线
面向 AI Agent 从邮件/会议纪要/Excel 向 EngDeck 录入或重写任务时，**必须遵守以下编写规范**：

1. **标题长度与结构（`<= 45` 字）**：采用 `【对象/站场】核心事项（关键编号）` 格式，一屏内可辨识，不在标题塞长句背景。
2. **描述格式规范（HTML 与 Markdown 均统一支持 `<table>`，禁用内联 `style`）**：
   - EngDeck 任务 `description` 与知识库 `/docs` **统一支持富文本表格 `<table>`**（`<thead>`/`<tbody>`/`<tr>`/`<th>`/`<td>`），编辑与保存均不会剥离表格标签。
   - 写入接口默认 `descriptionFormat: "html"`：内容须以 `<` 开头，仅使用白名单标签：`<p>`、`<h3>`、`<ul>`、`<ol>`、`<li>`、`<strong>`、`<em>`、`<s>`、`<code>`、`<pre>`、`<blockquote>`、`<a>`、`<table>`、`<thead>`、`<tbody>`、`<tr>`、`<th>`、`<td>`、`<hr>`、`<br>`，**严禁**内联 `style="..."` 属性，也**禁止**在 `descriptionFormat: "html"` 下输出裸 Markdown。
   - 若直接传入 Markdown（含 GFM 表格），请显式传 **`descriptionFormat: "markdown"`**，由服务端同构转换器转为安全白名单 HTML 入库。
3. **专业归属、来源溯源与幂等防并发**：
   - 创建/更新任务时优先填写 `discipline`（先用 `list_disciplines` 获取有效编码）与结构化 `sourceRef`（`{ kind, subject, sender, date, ref, url }`）。
   - `create_task`、`add_task_follow_up`、`create_doc` 均支持 `idempotencyKey`（重试安全去重）；`update_task` 支持 `expectedUpdatedAt` 乐观并发锁（过期写入返回 `409`）。
4. **统一三段式卡片结构与邮件主题必填规范**：
   - **标准执行任务（150–400 字）**：顶部 `<p><strong>结论：</strong>一句话说明当前阶段与核心卡点。</p>` + `<h3>关键信息</h3>`（对象/文件、当前卡点、关键接口人，关键编号用 `<code>` 包裹）+ `<h3>有效依据</h3>`。
   - **重大变更主任务模板**：顶部 `<p><strong>定位：</strong>...</p>` + `<h3>变更概况</h3>` + `<h3>有效依据</h3>` + `<blockquote>完整历史时间线与原始邮件索引已归档至右侧「关联文档」；日常推进见下方「执行计划」与「跟进记录」。</blockquote>`；**禁止**在任务正文堆砌跨数月的时间线或几十封历史邮件全文。
   - **有效依据必须标出可检索邮件主题**：凡源于邮件或由邮件推进的任务，`<h3>有效依据</h3>` 与 `sourceRef.subject` 中**必须明确列出可检索的完整邮件主题**（正文中用 `<code>` 包裹，附日期与发件人，如 `<li><strong>邮件主题：</strong><code>RE: Plant Expansion Phase II - Cable Routing Scope</code>（2026-11-27，Client PM；关键结论）</li>`），方便人工直接复制主题回搜原邮件；**禁止**仅写“11/27 邮件”或用 `Inbox/24xxx`、`Sent/15xx`、`UID`、`MID <...>` 等内部数字编号替代邮件主题。确无独立往来邮件（如纯本地 RFQ 包或内部口径任务）时，写明真实来源（如 `<strong>来源依据：</strong>本地 RFQ 包 / RFQ List Rev.02（无独立往来邮件）`），严禁臆造邮件主题。
   - **长记录归档至知识库**：超过一屏的时间线与完整邮件索引，通过 `distill_task_to_doc` 或 `create_doc` + `link_task_doc` 归档到关联项目文档 `【历史归档】<KEY-N> ...`，任务卡片保持“当前决策面板”定位。
   - **零信息丢失 + 零 AI 废话**：去噪不等于删事实（所有关键编号、责任人、日期、金额必须保留在描述、结构化字段、自定义字段或归档文档之一）；严禁出现“本任务由 AI 自动整理”、“根据上述邮件分析如下”等机器人套话。

### 3.3 工程化知识库（`/docs`）、文控与 LLM Wiki 闭环
- **工程空间、已归档保护与视图分工**：按 **AI 背景页 / 有效基线 / 待确认草稿 / 最近更新** 导航，区分「项目空间」「专业与部门」「公共模板与术语」：
  - **项目空间收敛与归档只读保护**：知识库目录与健康检查项目选择器仅展示**活跃项目**及**已有文档的已归档项目**（隐藏空归档项目）；**已归档项目在知识库中严格只读**，禁止新建、编辑、追加、删除或初始化目录骨架。
  - **专业标识与部门空间**：管理员可在「系统管理 → 专业与部门（`/admin/departments`）」维护「工程专业标识」（`code` / 中英文名称 / 排序 / 启停）并关联部门 `hasDocSpace`（绑定专业编码的部门默认开放知识库空间，且全员可协作）；删除部门前若存在子部门、在用文档或回收站文档会被接口阻断。
  - **有效基线**（`docType = baseline` 且 `docStatus = effective`）：专门存放当前施工/采购/设计仍要照着执行的有效合同规范、设计输入或基线决议；过时或已被替代的版本改为 `superseded` 后会自动退出基线与默认检索。
  - **AI 背景置顶**（`pinnedForAi = true`）：AI 处理本项目任务/周报/问答前自动必读，每个项目建议控制在 **1～3 篇、单篇不超过 4000 字**（如项目背景卡、总索引），勿把长流水账全部置顶。
- **8 项工程文控字段**：`docNo`（文件号）、`docType`（`brief` / `baseline` / `tq_rfi` / `co_claim` / `vendor_vdr` / `mom` / `lesson` / `archive`）、`discipline`（默认含 `general` / `process` / `piping` / `mechanical` / `electrical` / `instrument` / `hvac` / `civil_steel` / `procurement`，可在管理端自定义扩展，通过 `list_disciplines` 获取实时编码）、`revision`、`docStatus`（`draft` / `review` / `effective` / `superseded`）、`sourceParty`、`effectiveDate`、`pinnedForAi` + `aiPolicy`（`editable` / `append_only` / `read_only`）。
- **LLM Wiki 三闭环骨架**（`init_project_doc_skeleton` 一键生成）：
  - **项目背景卡 + 知识库总索引**（`brief` / `pinnedForAi = true`）：AI 启动项目的结构化入口。
  - **《知识库巡检规则》**（Schema，默认 `aiPolicy = read_only`）：由工程师维护勾选框与补充约束，AI 只读遵守。
  - **《知识库维护与巡检日志》**（Log，默认 `aiPolicy = append_only`）：按时间顺序用 `append_doc` 记录结项沉淀与巡检摘要。
- **显式保存、版本回滚、双向引用与子树级联保护**：
  - **显式保存与并发冲突检测**：正文仅在点击「保存」时写入，未保存切走页面会弹出确认（保存并离开 / 放弃并离开 / 继续编辑）；保存、勾选待办与更新文控均校验 `expectedUpdatedAt`，并发修改时触发 `409` 冲突提示。
  - **单版本读取与回滚**：支持 `get_doc_revision` 查看指定历史版本快照与 Markdown，`restore_doc_revision` 先备份当前版本再恢复指定历史版本（受 `aiPolicy` 约束）。
  - **父页面迁移、整树删除保护与回收站恢复**：移动父页面（Web/REST `parentId`）仅限**同一空间**内，且禁止移入自身或后代节点；删除父页面会递归校验**全部子页面**的 `aiPolicy`（含 `read_only` / `append_only` 时整棵子树阻断删除），确认后原子软删整棵子树。支持通过 `/docs` 回收站或 `list_deleted_docs` / `restore_doc` 原子恢复整棵子树（遵守已归档项目只读保护与 `aiPolicy`；原父节点缺失时自动挂回空间根目录避免孤儿页）。
  - **Markdown 导出、打印与模板建页**：支持 `export_doc_markdown` / `GET /api/v1/docs/[id]/export?format=md&includeChildren=true` 导出含 YAML frontmatter 的单页或子树 Markdown；阅读页支持一键 Print/PDF（`@media print` 自动隐藏导航 chrome）；新建文档弹窗支持从公共空间（`scope=org`）模板一键建页。
  - **双向引用（Backlinks）与结项沉淀（Ingest）**：正文引用 `/docs/<文档ID>` 时，系统自动维护反向引用索引，`get_doc` 与页面底部均展示引用来源；`distill_task_to_doc` 支持「新建文档」与「追加到已有专题页」两种模式将任务正文/跟进/结项/附件自动沉淀并 `link_task_doc`。
- **确定性健康检查与按需上下文协议**：
  - `lint_project_docs` / `GET /api/v1/docs/lint` 零 Token 精确检查 6 项结构问题：`pinned_overflow`、`duplicate_doc_no`、`superseded_ref`、`stale_draft`、`missing_meta`、`orphan_doc`（其中 `orphan_doc` 自动跳过已作废页、`pinnedForAi` 页、骨架系统页及 `-(INDEX|SCHEMA|LOG)-001` 编码页）；「健康检查」弹窗支持按当前语言（`zh-CN`/`en`）生成自定义语义巡检提示词。
  - `get_project_context` 支持 `include`（`docs` / `openTasks` / `milestones` / `members` / `customFields` 或 `"all"`）与 `maxChars` 字符预算，默认过滤 `superseded` 文档并返回 `pinnedForAi` 正文；修改或追加前务必先调 `get_doc` 拿 `updatedAt` 并传 `expectedUpdatedAt` 防覆盖；语义巡检严禁直接覆盖 `effective` 基线（仅输出报告、追加日志或新建 `draft` 待确认草稿）。

---

## 4. AI Agent 接入、Toolset 裁剪与权限治理红线

EngDeck 内置原生 Streamable HTTP MCP 端点（`POST /api/mcp`），共暴露 **110 个工具**、**5 个原生 MCP Prompts** 与 **3 个只读 MCP Resources**，同时提供 stdio 桥接脚本 [`mcp-bridge/engdeck-mcp.mjs`](../../mcp-bridge/engdeck-mcp.mjs)。

1. **按场景裁剪 Toolsets（节省 Context Token）**：
   - 支持 8 个逻辑工具集：`core`、`tasks`、`follow_ups`、`docs`、`projects`、`reports`、`proposals`、`admin`。
   - HTTP 客户端可通过 `?toolsets=core,tasks,follow_ups` 或请求头 `X-EngDeck-Toolsets` 按需暴露子集；stdio 桥接可通过 `--toolsets` 或 `ENGDECK_MCP_TOOLSETS` 透传；省略时保持 100% 向后兼容暴露全部允许工具。
2. **原生 MCP Prompts 与只读 Resources**：
   - **5 个原生 Prompts**：`daily_standup_brief`（晨会简报）、`ingest_meeting_mom`（纪要入库与提案）、`draft_external_chase`（外部催办草稿）、`kb_semantic_audit`（知识库语义巡检）、`weekly_report_compile`（项目汇总与周报撰写）。
   - **3 个只读 Resources**：`engdeck://projects/{key}/context`、`engdeck://tasks/{key}`、`engdeck://docs/{id}`（服务端严格校验 `actor` 权限与 API Key `allowedProjectIds` 白名单）。
3. **专用机器人账号、三级权限与人类审批提案队列**：
   - API Key 权限保持 **`read_only` / `standard` / `full`** 三级：日常协作 Agent 默认授予 `standard` + 项目白名单（可建改任务、批量更新、应用 WBS 模板、写/批量写跟进、任务沉淀文档、改/追加非只读文档、恢复回收站文档、提交 AI 提案与维护外部方档案；拦截 `destructive` 与 `adminOnly` 工具及 `DELETE` / 系统管理 REST 接口）。
   - 需要人工先审核再落库的批量改动（如从长邮件拆解主/子任务 + 跟进 + 纪要文档），可调用 **`submit_proposal_batch`**（支持 `1..50` 条跨任务/文档操作、`$tempId` 链式引用及 `dryRun: true` diff 预检）暂存至 `/inbox`「AI 提案」队列，待工程师批复后再按序执行并触发审计/通知；待审期间可通过 `list_proposals` / `get_proposal` / `withdraw_proposal` 查询或撤回。
   - 删除含子任务操作、归档/恢复项目（`archive_project` / `restore_project`）、系统配置或永久删除已停用账号（`delete_user`，仅允许删除**已停用且非当前操作者**的账号）需经人工授权的 `full` 密钥（`adminOnly` 工具另需绑定 `super_admin`）。
4. **先读上下文再写入 & 遵循工作流门禁**：
   - 会话开始先调用 `whoami`、`list_projects`、`list_task_options`、`list_disciplines`；涉及具体项目先读取 `engdeck://projects/{key}/context` 或调用 `get_project_context(project, include: ["docs", "openTasks", "milestones"])`。
   - 流转状态至 `review` / `done` 前注意检查项目 `workflowRules`（确认人、关闭证据、按类型必填自定义字段）以及任务上的 `dependencyRisk` 警示；标准化多级工作包优先用 `list_task_templates` + `apply_task_template` 创建。
   - 周报汇总优先使用 `project_weekly_rollup`（自动对齐项目 `weekStartDay`）。
5. **通知偏好与原生出站 Webhook 格式**：
   - 用户可在 `/settings` 或 `PATCH /api/v1/me` 配置 `notificationPrefs.disabledTypes` 按类型静默站内通知；出站 Webhook 支持 **`generic_json`**、**`wecom_markdown`**（企业微信 Markdown）与 **`feishu_card`**（飞书交互卡片）三种格式。
6. **严格遵守兼容边界**：新配置统一使用 `ENGDECK_*` 环境变量与 `/api/mcp`。

---

## 5. 进阶参考索引

- **MCP 配置、Toolset 分组、全量 110 工具 / 5 Prompts / 3 Resources 与 Agent 配方**：见 [references/mcp-and-api-playbook.md](references/mcp-and-api-playbook.md)
- **URL 筛选速查、Key Upsert / 自定义字段 Excel 往返、周报汇总、WBS 模板、Webhook 格式与验签**：见 [references/workflows-and-excel-guide.md](references/workflows-and-excel-guide.md)
