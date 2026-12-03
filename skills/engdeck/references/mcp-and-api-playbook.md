# EngDeck MCP 与 REST API 实战手册 (v1.7.0)

## 1. 客户端接入方式（支持 `?toolsets=` 作用域裁剪）

### 方式 A：原生 Streamable HTTP（推荐）
支持 HTTP MCP 的客户端（如 Claude Code、Cursor、Antigravity 等）直接连接。可通过 `?toolsets=` 查询参数或 `X-EngDeck-Toolsets` 请求头按需限定暴露的工具集（省略则默认暴露该密钥允许的全部 110 个工具）：

```json
{
  "mcpServers": {
    "engdeck": {
      "url": "<ENGDECK_URL>/api/mcp?toolsets=core,tasks,follow_ups",
      "headers": {
        "Authorization": "Bearer <ENGDECK_API_KEY>"
      }
    }
  }
}
```

### 方式 B：stdio 桥接（仅支持 stdio 的客户端）
使用仓库自带的零外部依赖桥接脚本 `mcp-bridge/engdeck-mcp.mjs`（需 Node.js 18+，推荐 20+），支持 `--toolsets` 参数或 `ENGDECK_MCP_TOOLSETS` 环境变量：

```json
{
  "mcpServers": {
    "engdeck": {
      "command": "node",
      "args": ["/path/to/engdeck/mcp-bridge/engdeck-mcp.mjs"],
      "env": {
        "ENGDECK_URL": "<ENGDECK_URL>",
        "ENGDECK_API_KEY": "<ENGDECK_API_KEY>",
        "ENGDECK_MCP_TOOLSETS": "core,tasks,follow_ups"
      }
    }
  }
}
```

> 提示：对接本机开发服务或 Docker Compose 默认映射端口时，请显式指定 `ENGDECK_URL=http://localhost:4317`；未设置时脚本默认回退到 `http://localhost:3000`。

---

## 2. API 密钥权限矩阵与 Toolsets 分组

### 2.1 三级密钥权限模式

| 模式 (`accessMode`) | MCP 工具边界 | REST `/api/v1` 边界 | 适用场景 |
| :--- | :--- | :--- | :--- |
| `read_only` | 仅允许 `readOnly: true` 工具及只读 Resources/Prompts | 仅允许 `GET` / `HEAD` | 巡检 Agent、数据看板、只读问答 |
| `standard` | 允许非破坏性读写（含 AI 提案预提交、应用 WBS 模板、外部方维护与回收站恢复）；拦截 `destructive` 与 `adminOnly` 工具；尊重文档 `aiPolicy` | 禁止 `DELETE`；禁止 `/api/v1/(users\|departments\|disciplines\|config\|webhooks)` | 邮件/纪要自动落跟进、批量推进、AI 提案送审、文档沉淀、周报汇总（推荐默认） |
| `full` | 继承绑定用户的完整权限 | 继承绑定用户的完整权限 | 超级管理员批处理或需要删除/归档恢复/系统配置的自动化任务 |

- 所有模式均可叠加 **项目白名单（`allowedProjectIds`）**，与用户自身可见项目取交集（同时作用于 MCP Tools 与 MCP Resources）。
- 所有经 API Key 发起的变更在站内动态、变更日志、评论、跟进、文档修订历史与结项记录中均会附带 `viaAgent: true`（「通过 Agent」）标记。

### 2.2 八大 MCP Toolsets（`?toolsets=`）

| Toolset Key | 工具数 | 典型包含范围 |
| :--- | :---: | :--- |
| `core` | 7 | `whoami`、`get_dashboard`、`global_search`、`list_projects`、`list_task_options`、`list_users`、`list_disciplines` |
| `tasks` | 29 | 任务 CRUD/批量更新/状态流转/历史、子任务、依赖、标签、任务自定义字段、评论、附件、`list_task_templates`、`apply_task_template` |
| `follow_ups` | 13 | 跟进记录（单条/批量）、结项记录、交接单、通知读写、外部责任方档案与 `get_external_chase_list` |
| `docs` | 24 | `get_project_context`、空间/目录树、文档检索/读写/追加/修订/回滚/沉淀/骨架/导出/回收站/恢复/健康检查/互链 |
| `projects` | 14 | 项目详情/创建/更新/归档/恢复/成员/动态/负荷、里程碑 CRUD |
| `reports` | 9 | 周报列表/个人草稿/填报、`project_weekly_rollup`、工时记录 CRUD |
| `proposals` | 4 | `submit_proposal_batch`、`list_proposals`、`get_proposal`、`withdraw_proposal` |
| `admin` | 10 | 部门查询与用户/部门/自定义字段管理（其中写操作为 `adminOnly`） |

> 解析规则：`parseToolsetsParam` 自动忽略空 token 与无效工具集名，去重并规范排序用于服务端缓存；省略、`""`、`all` 或全选 8 个时等同于不过滤（暴露该密钥权限内的全部 110 个工具）。

---

## 3. 原生 MCP Prompts（5 个）与只读 Resources（3 个）

### 3.1 原生 MCP Prompts（`prompts/list` & `prompts/get`）
所有 Prompt 参数均按 MCP 协议接收字符串值：
- `daily_standup_brief` `(project?, discipline?)`：串联 `whoami`、`get_dashboard`、`search_tasks`、`get_external_chase_list` 与 `list_notifications`，输出今日跟进、外部 SLA 升级、依赖延期风险与下一步建议。
- `ingest_meeting_mom` `(project, meetingDate, useProposals?)`：读取项目上下文、专业字典与现存任务，按三段式规范拆解 WBS 任务、跟进与 `append_only` 纪要，默认走 `submit_proposal_batch`（`useProposals="true"`）送 `/inbox` 审核。
- `draft_external_chase` `(project, externalParty?, lang?)`：调用 `get_external_chase_list`（`lang` 支持 `zh-CN` / `en`，默认 `zh-CN`）并核对最新往来邮件主题，生成按 SLA 排序的催办摘要与可直接发送的跟进信。
- `kb_semantic_audit` `(project)`：结合 `lint_project_docs`、项目《知识库巡检规则》（`read_only`）与 `engdeck://projects/{key}/context` 执行结构与语义巡检，严禁静默覆写 `effective` 基线。
- `weekly_report_compile` `(project, week?)`：调用 `project_weekly_rollup`（自动对齐项目 `weekStartDay`）、`list_weekly_reports` 与 `weekly_report_draft`，生成项目周报汇总与个人周报草稿。

### 3.2 原生只读 MCP Resources（`resources/templates/list` & `resources/read`）
- `engdeck://projects/{key}/context`：等价 `getProjectContext(actor, key, { include: "all" })`，返回项目元数据、置顶背景文档、活跃任务、里程碑、成员与自定义字段。
- `engdeck://tasks/{key}`：等价 `getTask(actor, key)`，返回任务完整详情（含 `discipline`、`sourceRef`、`dependencyRisk`、`subtasks`、`externalParty` 与自定义字段）。
- `engdeck://docs/{id}`：等价 `getDoc(actor, Number(id))`，返回文档内容、文控字段、路径、子页面与 `backlinks`。
> 权限边界：全部 3 个 Resource 严格复用服务端权限校验与 `apiKeyScope.allowedProjectIds` 项目白名单；越权或非法 ID 返回标准 MCP 错误而不泄露数据。

---

## 4. MCP 工具按领域速查（全量 110 个工具）

> 权限注解说明：`[readOnly]` 在 `read_only` / `standard` / `full` 下均可用；无标签写工具在 `standard` / `full` 下可用；`[destructive]` 仅 `full` 可用；`[adminOnly]` 仅绑定 `super_admin` 且使用无项目白名单限制的 `full` 密钥时可用。

### 上下文、工作台、检索、通知与项目（15 个）
- `whoami` `[readOnly]`：查看当前密钥绑定用户与权限上下文
- `get_dashboard` `[readOnly]`：拉取工作台统计与待办队列摘要
- `global_search` `[readOnly]` `(query, project, discipline, docStatus, docNo, limit)`：跨任务（含跟进记录匹配 `matchedFollowUp`）、项目与文档的全局检索（对应 REST `GET /api/v1/search`）
- `list_notifications` `[readOnly]` `(unread, before, limit)` / `mark_notifications_read` `(ids, all)`：拉取通知（遵循项目白名单）或标记指定/全部通知已读
- `list_projects` `[readOnly]` `(status, query)` / `get_project` `[readOnly]` `(project)` / `get_project_activity` `[readOnly]` `(project, limit)` / `get_project_workload` `[readOnly]` `(project)`：查询可见项目详情（含 `color`、`icon`、`weekStartDay`、`workflowRules`）、成员角色、项目动态及各成员在办/逾期/已闭环任务数与近 30 天工时
- `create_project` `(key, name, description, color, icon, startDate, endDate, members)` / `update_project` `(project, name, description, color, icon, startDate, endDate, owner, weekStartDay, workflowRules)` / `archive_project` `[destructive]` `(project, archived)` / `restore_project` `[destructive]` `(project)` / `add_project_member` `[destructive]` `(project, user, role)` / `remove_project_member` `[destructive]` `(project, user)`：项目创建、外观、工作周起始日（`0` 周日 / `1` 周一）、工作流门禁、归档/恢复与成员管理

### 任务、主/子任务、WBS 模板、跟进与结项（15 个）
- `list_task_options` `[readOnly]`：获取全系统 `statuses`（含 `category`）、`types`、`priorities` 的精确 `key`
- `search_tasks` `[readOnly]`：按 `scope`、`query`（含 `KEY-N` 及跟进记录）、`project`、`discipline`、`status`、`priority`、`type`、`assignee`、`state`、`due`、`followUp`、`waiting`、`level`（`"all"` | `"top"` | `"sub"`）、`parent`、`sort`、`order`、`page`、`pageSize` 检索任务；返回精简列表（含 `discipline`、`parentKey` / `parentId`、`subtasks` 计数与 `dependencyRisk`）
- `get_task` `[readOnly]` `(task)`：获取单任务全量字段（含 `discipline`、`sourceRef`、`dependencyRisk`、`externalPartyId`、`externalParty`、`updatedAt`、`parent`、`subtasks`、最新进展与历史结项记录）
- `create_task` `(project, title, description, descriptionFormat, discipline, status, type, priority, assignee, reviewer, parent, startDate, dueDate, waitingSince, nextFollowUpDate, nextAction, waitingOn, externalPartyId, completionCriteria, closure, estimateHours, idempotencyKey, sourceRef)`：创建任务，支持 `descriptionFormat: "html" | "markdown"`（均支持 `<table>`）、`discipline`、`externalPartyId`、`idempotencyKey`、`sourceRef` 与 `parent`（最大 3 级深度校验）
- `update_task` `(task, ..., expectedUpdatedAt, sourceRef)`：局部更新任务（传 `null` 清空可选字段；`expectedUpdatedAt` 校验并发修改返回 `409 conflict`；流转至 `review`/`done` 时执行项目 `workflowRules` 门禁校验）
- `bulk_update_tasks` `(tasks, status, assignee, priority, nextFollowUpDate, waitingOn, parent)`：单事务批量更新最多 50 条任务的状态（仅限开放状态）、负责人、优先级、下次跟进日、等待对象或所属主任务
- `move_task` `(task, status, before, orderedIds, closure)`：在看板流转状态并重排位置；移入关闭列必须传 `closure: { result, evidence? }`，并受项目 `workflowRules` 门禁校验
- `list_task_templates` `[readOnly]` `(project, includeOrg)`：查询项目级与组织级 WBS 任务模板（含层级条目与可选定时周期配置）
- `apply_task_template` `(templateId, project, baseDate, assignee, idempotencyPrefix)`：将指定 WBS 模板在目标项目中实例化为最多 3 级主/子任务树（自动按 `baseDate` 计算起止偏移日期）
- `list_task_follow_ups` `[readOnly]` `(task)` / `add_task_follow_up` `(task, summary, detail, nextAction, waitingOn, nextFollowUpDate, idempotencyKey, sourceRef)` / `batch_add_follow_ups` `(items)`：读取历史进展（含 `sourceRef`），追加单条跟进或单事务批量追加 1..50 条跟进
- `list_task_closures` `[readOnly]` `(task)` / `get_task_history` `[readOnly]` `(task, limit)`：查看结项依据与字段级变更审计
- `delete_task` `[destructive]` `(task, subtaskStrategy)`：软删除任务，支持 `subtaskStrategy`：`"block"`（默认）、`"promote"` 或 `"cascade"`

### 子任务、依赖、交接、标签、里程碑与自定义字段（25 个）
- `list_subtasks` `[readOnly]` `(task)` / `list_dependencies` `[readOnly]` `(task)` / `add_dependency` `(task, other, relation)` / `remove_dependency` `[destructive]` `(task, other)`
- `list_handoffs` `[readOnly]` `(task)` / `create_handoff` `(task, to, content)` / `respond_handoff` `(handoffId, status)` / `withdraw_handoff` `[destructive]` `(handoffId)`
- `list_labels` `[readOnly]` `(project, onlyGlobal)` / `create_label` `(project, global, name, color)` / `update_label` `(labelId, name, color)` / `delete_label` `[destructive]` `(labelId)` / `get_task_labels` `[readOnly]` `(task)` / `set_task_labels` `(task, labelIds)`
- `list_custom_fields` `[readOnly]` `(project, all)` / `get_task_custom_fields` `[readOnly]` `(task)` / `set_task_custom_fields` `(task, values)` / `create_custom_field` `[adminOnly]` `(name, key, type, options, required, project)` / `update_custom_field` `[adminOnly]` `(fieldId, name, options, required)` / `delete_custom_field` `[adminOnly, destructive]` `(fieldId)`
- `list_milestones` `[readOnly]` `(project)` / `get_milestone` `[readOnly]` `(milestoneId)` / `create_milestone` `(project, name, description, startDate, dueDate, status)` / `update_milestone` `(milestoneId, name, description, startDate, dueDate, status)` / `delete_milestone` `[destructive]` `(milestoneId)`

### 工程化知识库、协作、周报汇总与工时（39 个）
- `get_project_context` `[readOnly]` `(project, includeDocBody, include, maxChars)`：Agent 启动项目工作的按需简报；`include` 支持 `["docs","openTasks","milestones","members","customFields"]` 或 `"all"`
- `init_project_doc_skeleton` `(project)`：为活跃项目一键初始化工程目录与 LLM Wiki 骨架（含 `read_only`《知识库巡检规则》与 `append_only`《知识库维护与巡检日志》）
- `list_doc_spaces` `[readOnly]` `()` / `list_doc_tree` `[readOnly]` `(project)`
- `list_docs` `[readOnly]` `(view, scope, query, project, docType, discipline, docStatus, pinnedForAi, includeSuperseded, limit)` / `search_docs` `[readOnly]` `(query, project, docNo, docType, discipline, docStatus, pinnedForAi, includeSuperseded, limit)`
- `lint_project_docs` `[readOnly]` `(project, staleDraftDays, maxPinnedDocs, maxPinnedChars, rules)`：零 Token 确定性知识库健康检查
- `get_doc` `[readOnly]` `(docId)` / `list_doc_revisions` `[readOnly]` `(docId)` / `get_doc_revision` `[readOnly]` `(docId, revisionId)` / `restore_doc_revision` `(docId, revisionId)`
- `create_doc` / `update_doc` / `append_doc` / `distill_task_to_doc`
- `delete_doc` `[destructive]` `(docId)` / `list_deleted_docs` `[readOnly]` `(scope, project, limit)` / `restore_doc` `(docId)` / `export_doc_markdown` `[readOnly]` `(docId, includeChildren)` / `set_doc_flag` `(docId, flag, on)`
- `list_task_docs` `[readOnly]` `(task)` / `link_task_doc` `(task, docId)` / `unlink_task_doc` `[destructive]` `(task, docId)` / `list_doc_tasks` `[readOnly]` `(docId)`
- `list_comments` `[readOnly]` `(task)` / `add_comment` `(task, body)`
- `list_attachments` `[readOnly]` `(task)` / `upload_attachment` `(task, filename, contentBase64, mimeType)` / `download_attachment` `[readOnly]` `(attachmentId)` / `delete_attachment` `[destructive]` `(attachmentId)`
- `list_weekly_reports` `[readOnly]` `(project, week)` / `weekly_report_draft` `[readOnly]` `(project, week)` / `upsert_weekly_report` `(project, week, content)` / `project_weekly_rollup` `[readOnly]` `(project, week)`（四者均自动对齐项目 `weekStartDay`：`0` 周日 / `1` 周一）
- `list_task_work_logs` `[readOnly]` `(task)` / `list_project_work_logs` `[readOnly]` `(project, from, to, user)` / `log_work` `(task, hours, workDate, note, user)` / `update_work_log` `(workLogId, hours, workDate, note)` / `delete_work_log` `[destructive]` `(workLogId)`

### AI 提案队列与外部责任方协同（7 个）
- `submit_proposal_batch` `(batchTitle, dryRun, items)`：向 `/inbox`「AI 提案」队列提交 `1..50` 条暂存变更（支持 `$tempId` 链式引用与 `dryRun: true` diff 预检）
- `list_proposals` `[readOnly]` `(project, batchId, status, proposer, page, pageSize)` / `get_proposal` `[readOnly]` `(id)` / `withdraw_proposal` `(id, batchId)`
- `list_external_parties` `[readOnly]` `(project, includeGlobal, includeInactive, query)` / `upsert_external_party` `(id, project, name, shortCode, company, discipline, contactName, email, phone, notes, isActive)`
- `get_external_chase_list` `[readOnly]` `(project, externalParty, locale, minWaitingDays)`

### 用户、部门与专业字典（9 个，写操作为 `adminOnly`）
- `list_users` `[readOnly]` `(query, departmentId, status)` / `list_departments` `[readOnly]` `()` / `list_disciplines` `[readOnly]` `(includeInactive)`
- `create_user` `[adminOnly]` / `update_user` `[adminOnly]` / `delete_user` `[adminOnly, destructive]`
- `create_department` `[adminOnly]` / `update_department` `[adminOnly]` / `delete_department` `[adminOnly, destructive]`

---

## 5. 可复用 Agent 工作流配方与填写模板

### 配方 1：新任务录入与去噪规范（HTML / Markdown + `<table>` + 幂等与溯源）
1. 先读取 `engdeck://projects/{key}/context` 或调 `get_project_context(project, include: ["docs", "openTasks"])`、`list_disciplines()` 与 `search_tasks(project, query)`，确认背景基准与是否已有同事项主任务；若属于某变更/工作包的拆解项，传入 `parent: "<KEY-N>"`。
2. 标题严格控制在 **45 字以内**，采用 `【对象/站场】核心事项（关键编号）`。
3. `description` 与知识库统一支持 `<table>` 富文本表格：
   - 方式 A（默认 `descriptionFormat: "html"`）：传入以 `<` 开头的白名单 HTML（含 `<p>`、`<h3>`、`<ul>`、`<ol>`、`<li>`、`<strong>`、`<code>`、`<blockquote>`、`<a>`、`<table>`、`<thead>`、`<tbody>`、`<tr>`、`<th>`、`<td>`；**禁止内联 `style` 与裸 Markdown**）。
   - 方式 B（`descriptionFormat: "markdown"`）：直接传入 Markdown（含 GFM 表格），由服务端自动转为白名单 HTML。
   - **邮件主题必填约束**：凡源于或经邮件推进的任务，`<h3>有效依据</h3>` 与 `sourceRef.subject` 中必须明确标出可检索的完整邮件主题（正文中用 `<code>` 包裹，附日期与发件人），严禁用 `Inbox/24xxx`、`Sent/15xx`、`UID` 或 `MID <...>` 替代；确无独立往来邮件时写明真实来源，严禁臆造邮件主题。
```html
<p><strong>结论：</strong>已完成现场踏勘，待业主签批变更范围后启动材料采购。</p>
<h3>关键信息</h3>
<ul>
  <li><strong>对象/文件：</strong><code>CO-001</code> / <code>PJ-EPC-T-26-0001</code></li>
  <li><strong>当前卡点：</strong>若 <code>12-05</code> 前未收到签批反馈，将影响长周期电缆下料。</li>
  <li><strong>关键接口人：</strong>Owner PMT / 电气施工分包</li>
</ul>
<h3>有效依据</h3>
<ul>
  <li><strong>邮件主题：</strong><code>RE: Cooling Pump Package // CO-001 Delivery Scope</code>（2026-11-26，Owner PM；要求提供变更交付清单）</li>
</ul>
```
4. 传入 `discipline`、`sourceRef`（`{ kind: "email", subject: "...", sender: "...", date: "2026-11-26" }`）与 `idempotencyKey`防止重试建重；更新已有任务时传入 `expectedUpdatedAt` 防覆盖。
5. 超过一屏的历史时间线与原始邮件清单不塞入任务正文：用 `distill_task_to_doc` 或 `create_doc` + `link_task_doc` 保存无损记录。

### 配方 2：外部邮件 / 纪要自动归档到跟进记录
1. 调用 `global_search` 或 `search_tasks`（`project` + `query` 匹配编号、关键字或历史跟进），定位目标主/子任务 `KEY-N`。
2. 调用 `get_task` 与 `list_task_follow_ups` 读取最近一条进展，或直接通过唯一 `idempotencyKey` 防止重复写入同一封邮件。
3. 单条使用 `add_task_follow_up`（多条使用 `batch_add_follow_ups` 一次最多 50 条），传入精简 `summary`、Markdown 格式 `detail`、结构化 `sourceRef` 与 `idempotencyKey`，并视邮件状态同步更新 `waitingOn` / `nextAction` / `nextFollowUpDate`。
4. 如邮件明确表示对方已签批或事项完结，先核对项目 `workflowRules`（确认人/必填自定义字段），再调用 `move_task` 推进至复核或完成状态，并在 `closure.result` 中写明依据摘要。

### 配方 3：安全维护工程知识库文档与版本回滚
1. 修改文档前先调 `get_doc(docId)`（或读取 `engdeck://docs/{id}`）检查 `aiPolicy` 与 `updatedAt`（并确认所属项目非 `archived`）。
2. 若为 `append_only`（如会议纪要/历史归档），直接调用 `append_doc(docId, { heading, markdown, expectedUpdatedAt, changeNote })`。
3. 若为 `editable` 且修订版次替代旧版，先建新版本文档拿到 `newId`，再对旧版调用 `update_doc(oldId, { docStatus: "superseded", supersededByDocId: newId, expectedUpdatedAt, changeNote })`。
4. 如需比对或回滚历史修订，先调 `list_doc_revisions` + `get_doc_revision` 确认目标版本内容，再调 `restore_doc_revision`。

### 配方 4：项目周报汇总、WBS 模板实例化与带证据结项
- **项目周报汇总**：优先调 `project_weekly_rollup(project, week)` 获取按项目 `weekStartDay` 对齐的汇总指标、分专业/分成员明细、风险清单与 Markdown（或使用 Prompt `weekly_report_compile`）；个人填报先调 `weekly_report_draft(project, week)` 再写入 `upsert_weekly_report`。
- **WBS 模板复用**：先调 `list_task_templates(project)` 找到模板 `id`，再调用 `apply_task_template(templateId, project, baseDate, assignee, idempotencyPrefix)` 一键生成多级父子任务与偏移排期。
- **结项与门禁**：用 `link_task_doc` 关联依据文档或 `upload_attachment` 上传签字件后，调用 `move_task` 传入 `closure: { result, evidence }`（满足项目 `workflowRules` 的 `requireReviewerOnReview`、`requireEvidenceOnReview`、`requiredCustomFieldsByType` 门禁）；注意关闭主任务不会自动关闭未完成的子任务。

### 配方 5：任务结项沉淀与知识库健康巡检（LLM Wiki 闭环）
1. **任务沉淀（Ingest）**：重要任务关闭时，直接调用 `distill_task_to_doc`（可选择 `mode: "append"` 追加到已有专题页，或 `mode: "create"` 自动创建并 `link_task_doc` 关联任务）。
2. **结构 + 语义巡检（Lint）**：直接运行 Prompt `kb_semantic_audit` 或按序调用 `lint_project_docs(project)`、`get_doc(schemaDocId)` 与 `get_project_context(project, include: ["docs", "openTasks"])`，结合 `backlinks` 评估影响范围，**绝不静默覆写 `effective` 基线**。

### 配方 6：AI 提案批量送审（`$tempId` 串联 + `dryRun` 预检）
1. 当需要把复杂邮件/会议纪要拆解为「新建主任务 + 子任务 + 跟进记录 + 会议纪要文档」并交由工程师审核再落库时，先用 `submit_proposal_batch(..., dryRun: true)` 校验权限、`$tempId` 有向引用及字段 diffPreview。
2. 确认无误后设 `dryRun: false` 正式入队（例如条目 1 `tempId: "$t1", operation: "create_task"`，条目 2 `operation: "create_task", payload: { ..., parent: "$t1" }`，条目 3 `operation: "add_follow_up", targetRef: "$t1"`）。
3. 工程师在 Web `/inbox`「AI 提案」Tab 按批次一键 Apply All 或单条批复后，系统按 `seq` 顺序执行并自动将 `$tempId` 解析为真实 `KEY-N` / `docId`，同步写入审计日志、通知与 Webhook。

### 配方 7：外部方 SLA 催办清单与知识库导出/恢复
1. 维护外部方档案并绑定任务：先调 `list_external_parties(project)` 确认档案 ID（必要时 `upsert_external_party` 补建），在 `create_task` / `update_task` 传入 `externalPartyId`（自动回填 `waitingOn`）。
2. 生成晨会催办清单：调用 `get_external_chase_list(project, locale: "zh-CN", minWaitingDays: 1)` 或使用 Prompt `draft_external_chase`。
3. 知识库模板、导出与误删恢复：用 `list_docs(scope: "org")` 查找公共模板，用 `export_doc_markdown(docId, includeChildren: true)` 导出整棵子树（含 YAML frontmatter），误删文档可通过 `list_deleted_docs` + `restore_doc(docId)` 原子恢复。
