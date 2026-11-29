# EngDeck MCP 与 REST API 实战手册

## 1. 客户端接入方式

### 方式 A：原生 Streamable HTTP（推荐）
支持 HTTP MCP 的客户端（如 Claude Code、Cursor、Antigravity 等）直接连接：

```json
{
  "mcpServers": {
    "engdeck": {
      "url": "<ENGDECK_URL>/api/mcp",
      "headers": {
        "Authorization": "Bearer <ENGDECK_API_KEY>"
      }
    }
  }
}
```

### 方式 B：stdio 桥接（仅支持 stdio 的客户端）
使用仓库自带的零外部依赖桥接脚本 `mcp-bridge/engdeck-mcp.mjs`（需 Node.js 18+，推荐 20+）：

```json
{
  "mcpServers": {
    "engdeck": {
      "command": "node",
      "args": ["/path/to/engdeck/mcp-bridge/engdeck-mcp.mjs"],
      "env": {
        "ENGDECK_URL": "<ENGDECK_URL>",
        "ENGDECK_API_KEY": "<ENGDECK_API_KEY>"
      }
    }
  }
}
```

> 提示：对接本机开发服务或 Docker Compose 默认映射端口时，请显式指定 `ENGDECK_URL=http://localhost:4317`；未设置时脚本默认回退到 `http://localhost:3000`。

---

## 2. API 密钥权限矩阵

| 模式 (`accessMode`) | MCP 工具边界 | REST `/api/v1` 边界 | 适用场景 |
| :--- | :--- | :--- | :--- |
| `read_only` | 仅允许 `readOnly: true` 工具 | 仅允许 `GET` / `HEAD` | 巡检 Agent、数据看板、只读问答 |
| `standard` | 允许非破坏性读写；拦截 `destructive` 与 `adminOnly` 工具；尊重文档 `aiPolicy` | 禁止 `DELETE`；禁止 `/api/v1/(users\|departments\|disciplines\|config\|webhooks)` | 邮件/纪要自动落跟进、周报生成、知识库维护（推荐默认） |
| `full` | 继承绑定用户的完整权限 | 继承绑定用户的完整权限 | 超级管理员批处理或需要删除/系统配置的自动化任务 |

- 所有模式均可叠加 **项目白名单（`allowedProjectIds`）**，与用户自身可见项目取交集。
- 所有经 API Key 发起的变更在站内动态、变更日志、评论、跟进、文档修订历史与结项记录中均会附带 `viaAgent: true`（「通过 Agent」）标记。

---

## 3. MCP 工具按领域速查（全量 87 个工具）

> 权限注解说明：`[readOnly]` 在 `read_only` / `standard` / `full` 下均可用；无标签写工具在 `standard` / `full` 下可用；`[destructive]` 仅 `full` 可用；`[adminOnly]` 仅绑定 `super_admin` 且使用 `full` 密钥时可用。

### 上下文、工作台与项目（10 个）
- `whoami` `[readOnly]`：查看当前密钥绑定用户与权限上下文
- `get_dashboard` `[readOnly]`：拉取工作台统计与待办队列摘要
- `list_projects` `[readOnly]` `(status, query)` / `get_project` `[readOnly]` `(project)` / `get_project_activity` `[readOnly]` `(project, limit)`：查询可见项目详情（含 `color` 与 `icon`）、成员角色与项目动态
- `create_project` `(key, name, description, color, icon, startDate, endDate, members)` / `update_project` `(project, name, description, color, icon, startDate, endDate, owner)` / `archive_project` `[destructive]` `(project, archived)` / `add_project_member` `[destructive]` `(project, user, role)` / `remove_project_member` `[destructive]` `(project, user)`：项目创建、外观与成员管理（`icon` 支持 20 个预设 Lucide 图标 key 如 `briefcase`、`file-diff`、`wind`、`flame`、`factory`、`wrench`、`zap`、`gauge`、`hard-hat`、`package`、`truck`、`building-2`、`compass`、`layers`、`shield-check`、`cpu`、`globe`、`folder-kanban`、`milestone`、`clipboard-check`，传 `null` 回退 2 字符 Key 徽标）

### 任务、主/子任务、跟进与结项（11 个）
- `list_task_options` `[readOnly]`：获取全系统 `statuses`（含 `category`）、`types`、`priorities` 的精确 `key`
- `search_tasks` `[readOnly]`：按 `scope`、`query`（含 `KEY-N`）、`project`、`status`、`priority`、`type`、`assignee`、`state`、`due`、`followUp`（`"due"` / `"overdue"` / `"today"` / `"week"` / `"none"`）、`waiting`（`"true"` / `"false"`）、`level`（`"all"` | `"top"` | `"sub"`）、`parent`（`KEY-N` 或 ID）、`sort`、`order`、`page`、`pageSize` 检索任务；返回精简列表（含 `parentKey` / `parentId` 与 `subtasks` 计数）
- `get_task` `[readOnly]` `(task)`：获取单任务全量字段（含 `parent`、`subtasks`、最新进展与历史结项记录）
- `create_task` `(project, title, description, status, type, priority, assignee, reviewer, parent, startDate, dueDate, waitingSince, nextFollowUpDate, nextAction, waitingOn, completionCriteria, closure, estimateHours)`：创建任务，支持 `parent`（`KEY-N` 或数字 ID，受最大 3 级深度校验）与全部工程计划字段
- `update_task` `(task, title, description, status, type, priority, assignee, reviewer, parent, startDate, dueDate, waitingSince, nextFollowUpDate, nextAction, waitingOn, completionCriteria, closure, estimateHours)`：局部更新任务（传 `null` 清空可选字段；支持 `parent` 挂载或提升为主任务）
- `move_task` `(task, status, before, orderedIds, closure)`：在看板流转状态并重排位置；移入关闭列必须传 `closure: { result, evidence? }`
- `list_task_follow_ups` `[readOnly]` `(task)` / `add_task_follow_up` `(task, summary, detail, nextAction, waitingOn, nextFollowUpDate)`：读取历史进展或追加 Markdown 格式跟进记录，同时刷新下一步行动/等待对象/下次跟进日
- `list_task_closures` `[readOnly]` `(task)` / `get_task_history` `[readOnly]` `(task, limit)`：查看结项依据与字段级变更审计
- `delete_task` `[destructive]` `(task, subtaskStrategy)`：软删除任务，支持 `subtaskStrategy`：`"block"`（默认，有活跃子任务时阻断报错）、`"promote"`（子任务提升为主任务）或 `"cascade"`（连同子任务一并删除）

### 子任务、依赖、交接、标签、里程碑与自定义字段（25 个）
- `list_subtasks` `[readOnly]` `(task)` / `list_dependencies` `[readOnly]` `(task)` / `add_dependency` `(task, other, relation)` / `remove_dependency` `[destructive]` `(task, other)`
- `list_handoffs` `[readOnly]` `(task)` / `create_handoff` `(task, to, content)` / `respond_handoff` `(handoffId, status)` / `withdraw_handoff` `[destructive]` `(handoffId)`
- `list_labels` `[readOnly]` `(project, onlyGlobal)` / `create_label` `(project, global, name, color)` / `update_label` `(labelId, name, color)` / `delete_label` `[destructive]` `(labelId)` / `get_task_labels` `[readOnly]` `(task)` / `set_task_labels` `(task, labelIds)`
- `list_custom_fields` `[readOnly]` `(project, all)` / `get_task_custom_fields` `[readOnly]` `(task)` / `set_task_custom_fields` `(task, values)` / `create_custom_field` `[adminOnly]` `(name, key, type, options, required, project)` / `update_custom_field` `[adminOnly]` `(fieldId, name, options, required)` / `delete_custom_field` `[adminOnly, destructive]` `(fieldId)`
- `list_milestones` `[readOnly]` `(project)` / `get_milestone` `[readOnly]` `(milestoneId)` / `create_milestone` `(project, name, description, startDate, dueDate, status)` / `update_milestone` `(milestoneId, name, description, startDate, dueDate, status)` / `delete_milestone` `[destructive]` `(milestoneId)`

### 工程化知识库、协作、周报与工时（32 个，另见下列 `list_disciplines`）
- `get_project_context` `[readOnly]` `(project, includeDocBody)`：Agent 启动项目工作的一键简报（返回项目元数据、未作废的 `pinnedForAi` 全文、有效基线索引与最近有效文档；`includeDocBody` 默认 `true`）
- `init_project_doc_skeleton` `(project)`：为活跃项目一键初始化工程目录与 LLM Wiki 骨架（`00-项目背景与接口` 含《项目背景卡》《知识库总索引》《知识库巡检规则》(read_only) / `01-合同规范与基线决策` / `02-技术澄清（TQ/RFI）与变更（CO）` / `03-供应商资料（VDR/MAR）与采购包` / `04-会议纪要（MOM）与历史归档` 含《知识库维护与巡检日志》(append_only)；已归档项目禁止写入）
- `list_doc_spaces` `[readOnly]` `()` / `list_doc_tree` `[readOnly]` `(project)`：浏览项目空间、专业/部门空间与模板术语空间，返回工程文控属性（`docNo`、`docType`、`discipline`、`revision`、`docStatus`、`pinnedForAi`、`aiPolicy`）
- `list_docs` `[readOnly]` `(view, query, project, docType, discipline, docStatus, pinnedForAi, includeSuperseded, limit)` / `search_docs` `[readOnly]` `(query, project, docType, discipline, docStatus, pinnedForAi, includeSuperseded, limit)`：支持按 `view`（`recent` / `ai_context` / `baselines` / `drafts` / `favorites` / `following` / `visited`）与文控字段过滤，默认排除 `superseded`（如需历史旧版传 `includeSuperseded: true`）
- `lint_project_docs` `[readOnly]` `(project, staleDraftDays, maxPinnedDocs, maxPinnedChars, rules)`（及 REST `GET /api/v1/docs/lint?project=...`）：只读确定性知识库健康检查，零 Token 检测 `pinned_overflow` / `duplicate_doc_no` / `superseded_ref` / `stale_draft` / `missing_meta` / `orphan_doc`（自动跳过骨架系统页、`pinnedForAi`、`superseded` 及 `-(INDEX|SCHEMA|LOG)-001`），并返回 `schemaDocId` 与 `logDocId`
- `get_doc` `[readOnly]` `(docId)` / `list_doc_revisions` `[readOnly]` `(docId)`：读取文档全文（含表格的 Markdown `markdown`、TipTap JSON 与 `contentText`）、文控属性、`backlinks`（反向引用文档列表）、`updatedAt`（用于并发锁）及版本修订快照列表
- `create_doc` `(title, scope, project, departmentId, parentId, docNo, docType, discipline, revision, docStatus, sourceParty, effectiveDate, pinnedForAi, aiPolicy, content, markdown, contentText)`：新建文档（MCP 默认 `docStatus: "draft"`；已归档项目禁止写入）
- `update_doc` `(docId, title, content, markdown, contentText, expectedUpdatedAt, docNo, docType, discipline, revision, docStatus, supersededByDocId, sourceParty, effectiveDate, pinnedForAi, changeNote)`：更新文档与文控属性，强制校验 `aiPolicy`（`read_only` 禁止 AI 写入、`append_only` 禁止覆盖）与 `expectedUpdatedAt` 防并发覆盖（调整 `parentId` 移动或修改 `aiPolicy` 需经 Web 界面或 REST `PATCH /api/v1/docs/[id]`，且仅限同空间移动）
- `append_doc` `(docId, heading, markdown, content, contentText, separator, expectedUpdatedAt, changeNote)`：向现有文档安全追加区块，自动先保存旧版快照，是 `append_only` 文档的合规写入路径（支持 `expectedUpdatedAt` 并发校验；已归档项目禁止写入）
- `delete_doc` `[destructive]` `(docId)` / `set_doc_flag` `(docId, flag, on)`：`delete_doc` 会递归校验所有子页面的 `aiPolicy` 后原子软删整棵子树
- `list_task_docs` `[readOnly]` `(task)` / `link_task_doc` `(task, docId)` / `unlink_task_doc` `[destructive]` `(task, docId)` / `list_doc_tasks` `[readOnly]` `(docId)`（任务与文档双向互链）
- `list_comments` `[readOnly]` `(task)` / `add_comment` `(task, body)`
- `list_attachments` `[readOnly]` `(task)` / `upload_attachment` `(task, filename, contentBase64, mimeType)` / `download_attachment` `[readOnly]` `(attachmentId)` / `delete_attachment` `[destructive]` `(attachmentId)`
- `list_weekly_reports` `[readOnly]` `(project, week)` / `weekly_report_draft` `[readOnly]` `(project, week)` / `upsert_weekly_report` `(project, week, content)`
- `list_task_work_logs` `[readOnly]` `(task)` / `list_project_work_logs` `[readOnly]` `(project, from, to, user)` / `log_work` `(task, hours, workDate, note, user)` / `update_work_log` `(workLogId, hours, workDate, note)` / `delete_work_log` `[destructive]` `(workLogId)`

### 用户、部门与专业字典（9 个，写操作为 `adminOnly`）
- `list_users` `[readOnly]` `(query, departmentId, status)` / `list_departments` `[readOnly]` `()` / `list_disciplines` `[readOnly]` `(includeInactive)`：只读查询用户列表、部门树（含 `code`、`hasDocSpace`、`leader`、成员与文档数）及工程专业编码
- `create_user` `[adminOnly]` `(username, displayName, password, email, title, phone, departmentId, role)` / `update_user` `[adminOnly]` `(user, displayName, title, email, departmentId, role, isActive)`
- `delete_user` `[adminOnly, destructive]` `(user)`：永久删除**已停用（`isActive: false`）且非当前操作者**的账号并释放用户名，级联删除其工时与周报；任务、文档及负责部门记录保留并置空关联用户
- `create_department` `[adminOnly]` `(name, code, hasDocSpace, description, parentId, leader, sortOrder)` / `update_department` `[adminOnly]` `(id, name, code, hasDocSpace, description, parentId, leader, sortOrder)` / `delete_department` `[adminOnly, destructive]` `(id)`（存在子部门、在用文档或回收站文档时阻断删除）

---

## 4. 可复用 Agent 工作流配方与填写模板

### 配方 1：新任务录入与去噪规范（HTML 白名单）
1. 先调 `get_project_context(project)` 与 `search_tasks(project, query)`，确认背景基准与是否已有同事项主任务；若属于某变更/工作包的拆解项，传入 `parent: "<KEY-N>"`。
2. 标题严格控制在 **45 字以内**，采用 `【对象/站场】核心事项（关键编号）`。
3. `description` 必须是以 `<` 开头的合规 HTML（**禁止裸 Markdown、内联 `style` 及 `<table>` 标签**），采用「结论 + 关键信息 + 有效依据」三段式模板（150–400 字）：
   - **邮件主题必填约束**：凡源于或经邮件推进的任务，`<h3>有效依据</h3>` 中必须明确标出可检索的完整邮件主题（用 `<code>` 包裹，附日期与发件人），严禁用 `Inbox/24xxx`、`Sent/15xx`、`UID` 或 `MID <...>` 替代；确无独立往来邮件时写明真实来源（如 `<strong>来源依据：</strong>本地 RFQ 包 / 内部会议（无独立往来邮件）`），严禁臆造邮件主题。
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
4. 超过一屏的历史时间线与原始邮件清单不塞入任务正文：用 `create_doc`（或 `append_doc` 追加至已有 `append_only` 归档文档）保存无损记录，再用 `link_task_doc` 与任务互链。

### 配方 2：外部邮件 / 纪要自动归档到跟进记录
1. 调用 `search_tasks`（`project` + `query` 匹配编号或关键字），定位目标主/子任务 `KEY-N`。
2. 调用 `get_task` 与 `list_task_follow_ups` 读取最近一条进展，避免重复记录同一封邮件。
3. 调用 `add_task_follow_up`，传入精简 `summary`、Markdown 格式 `detail`（含结论、来源主题/发件人/日期），并视邮件状态同步更新 `waitingOn` / `nextAction` / `nextFollowUpDate`。
4. 如邮件明确表示对方已签批或事项完结，调用 `move_task` 推进至复核或完成状态，并在 `closure.result` 中写明依据摘要。

### 配方 3：安全维护工程知识库文档
1. 修改文档前先调 `get_doc(docId)` 检查 `aiPolicy` 与 `updatedAt`（并确认所属项目非 `archived`）。
2. 若为 `append_only`（如会议纪要/历史归档），直接调用 `append_doc(docId, { heading, markdown, expectedUpdatedAt, changeNote })`。
3. 若为 `editable` 且修订版次替代旧版，先建新版本文档拿到 `newId`，再对旧版调用 `update_doc(oldId, { docStatus: "superseded", supersededByDocId: newId, expectedUpdatedAt, changeNote })`。

### 配方 4：项目周报与带证据结项
- 周报：调用 `weekly_report_draft(project, week)` + 关键卡点 `list_task_follow_ups`，整理后写入 `upsert_weekly_report`。
- 结项：用 `link_task_doc` 关联依据文档或 `upload_attachment` 上传签字件后，调用 `move_task` 传入 `closure: { result, evidence }`；注意关闭主任务不会自动关闭未完成的子任务。

### 配方 5：任务结项沉淀与知识库健康巡检（LLM Wiki 闭环）
1. **任务沉淀（Ingest）**：重要任务关闭时，先通过 `search_docs` 或 `get_project_context` 判断是否已有专题页——若有（且 `aiPolicy !== "read_only"`），用 `append_doc` 追加决策结论并 `link_task_doc` 关联任务；如为全新主题再 `create_doc` 并互链。
2. **结构 + 语义巡检（Lint）**：
   - 先调 `lint_project_docs(project)` 与 `get_doc(schemaDocId)`（《知识库巡检规则》，`read_only`）明确已勾选规则与阈值。
   - 对照近期 `search_tasks` + `list_task_follow_ups` 与专题页 `get_doc`（结合 `backlinks` 判断影响范围）比对过时/矛盾点。
   - 按用户要求选择输出策略：**仅输出报告** / `append_doc` 写入 `logDocId`（《知识库维护与巡检日志》） / 新建 `docStatus: "draft"` 待确认草稿；**绝不静默覆写 `effective` 基线**。
