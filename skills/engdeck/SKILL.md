---
name: engdeck
description: EngDeck 工程项目管理、知识库与原生 MCP 工作台的高效使用技巧与 AI 协同实践指南。涵盖每日催办与外部等待队列、KEY-N 任务全生命周期与主子任务 WBS 层级、AI 任务去噪与规范化填写技巧、四视图与 Excel 批量往返、工程化知识库文控与 AI 上下文协议，以及通过 /api/mcp 或 mcp-bridge/engdeck-mcp.mjs 对接 AI Agent 的权限分级与操作规范（EngDeck usage, master/subtasks, engineering KB, AI task authoring, Excel round-trip, and MCP agent playbook）。
---

# EngDeck 使用与 AI 协同实践指南 (v1.4.0)

本指南面向使用 **EngDeck** 开展工程项目交付、跨外部方催办协同、主子任务拆解、工程文控知识库沉淀与 AI Agent 自动化协作的工程师与管理员。

---

## 1. 核心数据模型、字段分工与主/子任务 WBS

在 EngDeck 中，任务以 `<PROJECT_KEY>-<NUMBER>`（如 `PJ-12`）唯一标识。用好各字段与层级的语义边界，是保持台账清晰与多方协同的前提：

| 概念 | 职责定位 | 使用建议 |
| :--- | :--- | :--- |
| **主任务 / 子任务（WBS）** | 支持最多 **3 级**嵌套（主任务 → 子任务 → 孙任务）；子任务作为独立 `KEY-N` 可独立指派负责人、截止日、跟进记录与关闭证据 | 复杂变更/采购包用**主任务承载总览与 WBS**，把可独立关闭的执行动作拆为子任务；父单关闭不会自动级联关闭子任务 |
| **状态分类（Category）** | 系统状态映射为 5 类：`todo` / `in_progress` / `review` / `done` / `cancelled` | 状态流转时以 `category` 判断是否闭环，而非硬编码中文/英文状态名 |
| **负责人 vs 确认人（Reviewer）** | 负责人推进执行；确认人负责交付物/结果复核 | 存在内部复核环节时务必指定 `reviewer`，任务将自动进入对方工作台「待确认」队列 |
| **结构化推进字段** | `nextAction`、`waitingOn`、`completionCriteria`、`waitingSince`、`nextFollowUpDate` | 保持单句可执行动作，便于首页队列与 Excel 台账一屏扫读 |
| **跟进记录（Follow-ups）** | 结构化推进日志（支持 Markdown），可同步刷新 `nextAction`、`waitingOn`、`nextFollowUpDate` | **工程进展与外部沟通纪要优先记在跟进记录，不要反复覆盖任务描述** |
| **关闭结果与证据（Closure）** | 任务进入 `done` 或 `cancelled` 时必填 `result`，可选挂接 `doc` / `attachment` / `url` 证据 | 拒绝“无结论直接关闭”；外部确认邮件、签字单或文档链接优先挂入 `evidence` |

---

## 2. 每日工程推进闭环与四视图技巧

### 2.1 工作台三大队列（早晨巡检顺序）
打开工作台首页（`/`）按以下顺序处理当天事项：
1. **今日/逾期应跟进**（`followUpQueue`）→ 直达 `/tasks?scope=all&followUp=due&sort=followUp`。优先处理 `nextFollowUpDate <= 今天` 的未关闭任务，处理完后更新下次跟进日期或结项。
2. **等待外部方**（`waitingQueue`）→ 直达 `/tasks?scope=all&waiting=true`。按 `waitingSince` 自动计算「已等待 N 天」，长期未动项可触发催办或升级。
3. **待确认**（`reviewQueue`）→ 集中复核同事或 Agent 提请确认的任务，核验结果与依据后关闭或退回修改。

### 2.2 效率快捷键、侧边栏定制与全场景主/子任务视图
- **全局搜索（`Ctrl + K`）**：跨任务编号/标题、项目与知识库文档即时跳转；输入精确 `KEY-N` 可直达目标任务。
- **侧边栏快捷定制与折叠**：左侧项目列表支持直接打开外观弹层，在线切换项目 **12 色调色板**（新建项目自动顺延未用色）与 **20 种工程图标**（`icon` 为空时自动展示 2 字符 Key 徽标）；工作区侧边栏支持折叠态持久化，并在进入 `/docs` 时独立管理文档目录树展开。
- **上下文感知「+ 新建任务」**：顶栏保留全局唯一 `+ 新建任务` 按钮；处于某项目页时默认预选该项目，可在弹窗中直接指定「所属主任务」。
- **任务列表（`/tasks` 与项目列表 Tab）**：
  - 项目列表默认开启层级视图（`?hierarchy=0` 可切为平铺），主任务行显示子任务进度胶囊 `done/total`（含逾期红点）及悬停快速 `+ 子任务`；全局 `/tasks` 支持按层级筛选（`?level=top|sub`）与「树形分组」。
  - 批量操作栏支持将多选任务「设为子任务」或「提升为主任务」。
- **看板（Board）**：默认以 **主任务卡片** 模式展示（点击卡片脚部 `done/total` 可原地展开子任务列表），可随时切换为 **展开全部**（平铺全部主/子任务，偏好保存在浏览器本地）。
- **时间线 / 日历（Timeline / Calendar）**：时间线按里程碑分组内保持父子缩进并叠加子任务汇总范围虚线框；日历右上角支持一键切换 **显示子任务**，子任务条带 `↳` 前缀提示父任务归属。
- **任务详情页（`/tasks/<KEY>`）**：
  - 右侧明细支持「所属主任务」搜索切换；子任务区块支持原地改状态、改负责人、取消父子关联（提升为主任务）或「关联已有任务」。
  - **删除保护**：删除含活跃子任务的主任务时，默认接口返回 `409 (has_subtasks)`；界面提供「将子任务提升为独立主任务（默认）」与「连同全部子任务一并删除」二选一。
  - **关闭提醒**：主任务仍有未完成子任务时，结项弹窗会提示不会自动关闭子任务。

### 2.3 Excel 批量往返
- 列表导出 `.xlsx` 为 **16 列**（在 `KEY-N` 后第 2 列增加 `所属主任务` / `Parent` 以便整棵 WBS 结构往返与审计，内置公式注入转义）。
- Excel 批量导入模板包含 `所属主任务` / `Parent`（填同项目 `KEY-N`），预检阶段校验存在性与最大 3 级嵌套上限（超限报错 `parent_unknown` / `parent_depth_exceeded`）。

---

## 3. 工程项目落地实践与 AI 填写/去噪规范

### 3.1 无外部账号场景的「外部责任方」追踪
1. 在 `waitingOn` 填写清晰的外部责任方标识（如 `Owner-PM`、`Vendor-A / Elec`），并设置 `waitingSince` 与 `nextFollowUpDate`。
2. 每次外部沟通纪要追加一条**跟进记录**，保留来源线索（主题 / 发件人 / 日期），避免来回重写任务描述。
3. 工程台账特有字段（如 `Doc No.`、`Rev`、`CO#`、金额等）在管理员「任务配置 → 自定义字段」按项目维护。

### 3.2 AI 任务卡片去噪与规范化填写红线
面向 AI Agent 从邮件/会议纪要/Excel 向 EngDeck 录入或重写任务时，**必须遵守以下编写规范**：

1. **标题长度与结构（`<= 45` 字）**：采用 `【对象/站场】核心事项（关键编号）` 格式，一屏内可辨识，不在标题塞长句背景。
2. **描述格式红线（合法 HTML，禁用裸 Markdown 与内联 `style`）**：
   - EngDeck 任务 `description` 存储富文本 HTML：内容必须以 `<` 开头，仅使用白名单标签：`<p>`、`<h3>`、`<ul>`、`<li>`、`<ol>`、`<strong>`、`<code>`、`<blockquote>`、`<a>`、`<hr>`、`<br>`（注意：`<table>` 仅适用于知识库 `/docs`，任务 `description` 渲染器会剥离表格标签）。
   - **禁止**输出裸 Markdown（如 `**加粗**`、`### 标题`、`| col |`）或任何内联 `style="..."` 属性（会触发前端渲染降级或样式错位）。
3. **统一三段式卡片结构与邮件主题必填规范**：
   - **标准执行任务（150–400 字）**：顶部 `<p><strong>结论：</strong>一句话说明当前阶段与核心卡点。</p>` + `<h3>关键信息</h3>`（对象/文件、当前卡点、关键接口人，关键编号用 `<code>` 包裹）+ `<h3>有效依据</h3>`。
   - **重大变更主任务模板**：顶部 `<p><strong>定位：</strong>...</p>` + `<h3>变更概况</h3>` + `<h3>有效依据</h3>` + `<blockquote>完整历史时间线与原始邮件索引已归档至右侧「关联文档」；日常推进见下方「执行计划」与「跟进记录」。</blockquote>`；**禁止**在任务正文堆砌跨数月的时间线或几十封历史邮件全文。
   - **有效依据必须标出可检索邮件主题**：凡源于邮件或由邮件推进的任务，`<h3>有效依据</h3>` 中**必须明确列出可检索的完整邮件主题**（用 `<code>` 包裹，附日期与发件人，如 `<li><strong>邮件主题：</strong><code>RE: Plant Expansion Phase II - Cable Routing Scope</code>（2026-11-27，Client PM；关键结论）</li>`），方便人工直接复制主题回搜原邮件；**禁止**仅写“11/27 邮件”或用 `Inbox/24xxx`、`Sent/15xx`、`UID`、`MID <...>` 等内部数字编号替代邮件主题。确无独立往来邮件（如纯本地 RFQ 包或内部口径任务）时，写明真实来源（如 `<strong>来源依据：</strong>本地 RFQ 包 / RFQ List Rev.02（无独立往来邮件）`），严禁臆造邮件主题。
   - **长记录归档至知识库**：超过一屏的时间线与完整邮件索引，统一归档到关联项目文档 `【历史归档】<KEY-N> ...`（通过 `create_doc` + `link_task_doc` 互链），任务卡片保持“当前决策面板”定位。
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
- **显式保存、双向引用与子树级联保护**：
  - **显式保存与并发冲突检测**：正文仅在点击「保存」时写入，未保存切走页面会弹出确认（保存并离开 / 放弃并离开 / 继续编辑）；保存、勾选待办与更新文控均校验 `expectedUpdatedAt`，并发修改时触发 `409` 冲突提示。
  - **父页面迁移与整树删除保护**：移动父页面（Web/REST `parentId`）仅限**同一空间**内，且禁止移入自身或后代节点；删除父页面会递归校验**全部子页面**的 `aiPolicy`（含 `read_only` / `append_only` 时整棵子树阻断删除），确认后原子软删整棵子树。
  - **双向引用（Backlinks）与结项沉淀（Ingest）**：正文引用 `/docs/<文档ID>` 时，系统自动维护反向引用索引，`get_doc` 与页面底部均展示引用来源；任务结项或「沉淀为文档」支持「新建文档」与「追加到已有专题页」两种模式并自动 `link_task_doc`。
- **确定性健康检查与 AI 协同约束**：
  - `lint_project_docs` / `GET /api/v1/docs/lint` 零 Token 精确检查 6 项结构问题：`pinned_overflow`、`duplicate_doc_no`、`superseded_ref`、`stale_draft`、`missing_meta`、`orphan_doc`（其中 `orphan_doc` 自动跳过已作废页、`pinnedForAi` 页、骨架系统页及 `-(INDEX|SCHEMA|LOG)-001` 编码页）；「健康检查」弹窗支持按当前语言（`zh-CN`/`en`）生成自定义语义巡检提示词。
  - `get_project_context` 默认过滤 `superseded` 文档并返回 `pinnedForAi` 正文；修改或追加前务必先调 `get_doc` 拿 `updatedAt` 并传 `expectedUpdatedAt` 防覆盖；语义巡检严禁直接覆盖 `effective` 基线（仅输出报告、追加日志或新建 `draft` 待确认草稿）。

---

## 4. AI Agent 接入与权限治理红线

EngDeck 内置原生 Streamable HTTP MCP 端点（`POST /api/mcp`），同时提供 stdio 桥接脚本 [`mcp-bridge/engdeck-mcp.mjs`](../../mcp-bridge/engdeck-mcp.mjs)。

1. **专用机器人账号、三级权限与人员全生命周期**：
   - 日常协作 Agent 默认授予 `standard` + 项目白名单（可建改任务、写跟进、改/追加非只读文档；拦截 `destructive` 与 `adminOnly` 工具及 `DELETE` / 系统管理 REST 接口）。
   - 删除含子任务操作、系统配置或永久删除已停用账号（`delete_user`，仅允许删除**已停用且非当前操作者**的账号，释放用户名并级联清除其工时与周报，任务/文档/部门负责人记录保留置空）需经人工授权的 `full` 密钥（`adminOnly` 工具另需绑定 `super_admin`）。
   - Web 端「用户管理」支持新建账号或重置密码后「一键邀请」复制含 `/login?username=...` 与临时密码的登录指引。
2. **先读上下文再写入**：会话开始先调用 `whoami`、`list_projects`、`list_task_options`，涉及具体项目再先调 `get_project_context` 与 `search_tasks` 核对现存基线文档与主/子任务。
3. **写操作选对工具**：
   - 创建子任务或挂接父任务直接传 `parent`（支持 `KEY-N` 或数字 ID，解除传 `null`）；跨列拖拽调状态用 `move_task` 并带 `closure`。
   - 增量更新进展用 `add_task_follow_up`；知识库历史日志用 `append_doc`。
4. **严格遵守兼容边界**：新配置统一使用 `ENGDECK_*` 环境变量与 `/api/mcp`。

---

## 5. 进阶参考索引

- **MCP 配置、工具清单（含主/子任务与工程知识库）与 Agent 配方**：见 [references/mcp-and-api-playbook.md](references/mcp-and-api-playbook.md)
- **URL 筛选速查、16 列 Excel 导入导出与 Webhook 验签**：见 [references/workflows-and-excel-guide.md](references/workflows-and-excel-guide.md)
