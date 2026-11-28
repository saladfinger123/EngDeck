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

## 3. MCP 工具按领域速查

### 上下文与工作台
- `whoami`：查看当前密钥绑定用户与权限上下文
- `get_dashboard`：拉取工作台统计与待办队列摘要
- `list_projects` / `get_project` / `get_project_activity`：查询可见项目详情与项目动态

### 任务、主/子任务、跟进与结项
- `list_task_options`：获取全系统 `statuses`（含 `category`）、`types`、`priorities` 的精确 `key`
- `search_tasks`：按 `scope`、`query`（含 `KEY-N`）、`project`、`status`、`assignee`、`state`、`due`、`followUp`（支持 `"due"` / `"overdue"` / `"today"` / `"week"` / `"none"`）、`waiting`（布尔）、`level`（`"all"` | `"top"` | `"sub"`）、`parent`（`KEY-N` 或 ID）、`sort` 检索任务；返回精简列表（含 `parentKey` / `parentId` 与 `subtasks` 计数）
- `get_task`：获取单任务全量字段（含 `parent`、`subtasks`、最新进展与历史结项记录）
- `create_task`：创建任务，支持 `parent`（`KEY-N` 或数字 ID，受最大 3 级深度校验）与全部工程计划字段
- `update_task`：局部更新任务（传 `null` 清空可选字段；支持 `parent` 挂载或提升为主任务、`waitingSince`、`waitingOn`、`nextFollowUpDate`、`nextAction`、`completionCriteria`）
- `move_task`：在看板流转状态并重排位置；移入关闭列必须传 `closure: { result, evidence? }`
- `list_task_follow_ups` / `add_task_follow_up`：读取历史进展或追加 Markdown 格式跟进记录，同时刷新下一步行动/等待对象/下次跟进日
- `list_task_closures` / `get_task_history`：查看结项依据与字段级变更审计
- `delete_task`：软删除任务（标记为 `destructive`），支持 `subtaskStrategy`：`"block"`（默认，有活跃子任务时阻断报错）、`"promote"`（子任务提升为主任务）或 `"cascade"`（连同子任务一并删除）

### 子任务、依赖、交接与自定义字段
- `list_subtasks` / `list_dependencies` / `add_dependency` / `remove_dependency`
- `list_handoffs` / `create_handoff` / `respond_handoff` / `withdraw_handoff`
- `list_labels` / `get_task_labels` / `set_task_labels`（另有 `create_label` / `update_label` / `delete_label`）
- `list_custom_fields` / `get_task_custom_fields` / `set_task_custom_fields`（另有管理员创建/修改/删除自定义字段工具）
- `list_milestones` / `get_milestone` / `create_milestone` / `update_milestone` / `delete_milestone`

### 工程化知识库、协作、周报与工时
- `get_project_context`：Agent 启动项目工作的一键简报（返回项目元数据、未作废的 `pinnedForAi` 全文、有效基线索引与最近有效文档；`includeDocBody` 默认 `true`）
- `init_project_doc_skeleton`：为项目一键初始化工程目录与 LLM Wiki 骨架（`00-项目背景与接口` 含《项目背景卡》《知识库总索引》《知识库巡检规则》(read_only) / `01-合同规范与基线决策` / `02-技术澄清（TQ/RFI）与变更（CO）` / `03-供应商资料（VDR/MAR）与采购包` / `04-会议纪要（MOM）与历史归档` 含《知识库维护与巡检日志》(append_only)）
- `list_disciplines` / `list_doc_spaces` / `list_doc_tree`：查询可用工程专业编码，浏览项目空间、专业/部门空间与模板术语空间，返回工程文控属性（`docNo`、`docType`、`discipline`、`revision`、`docStatus`、`pinnedForAi`、`aiPolicy`）
- `list_docs` / `search_docs`：支持按 `view`（`recent` / `ai_context` / `baselines` / `drafts` / `favorites` / `following` / `visited`）、`project`、`docType`、`discipline`、`docStatus`、`pinnedForAi` 过滤，默认排除 `superseded`（如需历史旧版传 `includeSuperseded: true`）
- `lint_project_docs`（及 REST `GET /api/v1/docs/lint?project=...`）：只读确定性知识库健康检查，零 Token 检测 `pinned_overflow` / `duplicate_doc_no` / `superseded_ref` / `stale_draft` / `missing_meta` / `orphan_doc`，并返回 `schemaDocId` 与 `logDocId`
- `get_doc` / `list_doc_revisions`：读取文档全文（含表格的 Markdown `markdown`、TipTap JSON 与 `contentText`）、文控属性、`backlinks`（反向引用文档列表）、`updatedAt`（用于并发锁）及版本修订快照列表
- `create_doc` / `update_doc`：新建或更新文档，强制校验 `aiPolicy`（`read_only` 禁止 AI 写入、`append_only` 禁止 `update_doc` 覆盖正文），`update_doc` 支持传 `expectedUpdatedAt` 防并发覆盖与 `changeNote`
- `append_doc`：向现有文档安全追加区块（支持 `heading`、`markdown`、`separator`、`expectedUpdatedAt`、`changeNote`），自动先保存旧版快照，是 `append_only` 文档的合规写入路径
- `delete_doc` / `set_doc_flag`（收藏/关注）
- `list_task_docs` / `link_task_doc` / `unlink_task_doc` / `list_doc_tasks`（任务与文档双向互链）
- `list_comments` / `add_comment`
- `list_attachments` / `upload_attachment` / `download_attachment` / `delete_attachment`
- `list_weekly_reports` / `weekly_report_draft` / `upsert_weekly_report`
- `list_task_work_logs` / `list_project_work_logs` / `log_work` / `update_work_log` / `delete_work_log`

### 管理端（`adminOnly`）
- `list_users` / `list_departments` / `list_disciplines` / `create_user` / `update_user` / `create_department` / `update_department` / `delete_department`
- `create_project` / `update_project` / `archive_project` / `add_project_member` / `remove_project_member`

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
1. 修改文档前先调 `get_doc(docId)` 检查 `aiPolicy` 与 `updatedAt`。
2. 若为 `append_only`（如会议纪要/历史归档），直接调用 `append_doc(docId, { heading, markdown, expectedUpdatedAt, changeNote })`。
3. 若为 `editable` 且修订版次替代旧版，先建新版本文档拿到 `newId`，再对旧版调用 `update_doc(oldId, { docStatus: "superseded", supersededByDocId: newId, changeNote })`。

### 配方 4：项目周报与带证据结项
- 周报：调用 `weekly_report_draft(project, week)` + 关键卡点 `list_task_follow_ups`，整理后写入 `upsert_weekly_report`。
- 结项：用 `link_task_doc` 关联依据文档或 `upload_attachment` 上传签字件后，调用 `move_task` 传入 `closure: { result, evidence }`；注意关闭主任务不会自动关闭未完成的子任务。

### 配方 5：任务结项沉淀与知识库健康巡检（LLM Wiki 闭环）
1. **任务沉淀（Ingest）**：重要任务关闭时，先通过 `search_docs` 或 `get_project_context` 判断是否已有专题页——若有（且 `aiPolicy !== "read_only"`），用 `append_doc` 追加决策结论并 `link_task_doc` 关联任务；如为全新主题再 `create_doc` 并互链。
2. **结构 + 语义巡检（Lint）**：
   - 先调 `lint_project_docs(project)` 与 `get_doc(schemaDocId)`（《知识库巡检规则》，`read_only`）明确已勾选规则与阈值。
   - 对照近期 `search_tasks` + `list_task_follow_ups` 与专题页 `get_doc`（结合 `backlinks` 判断影响范围）比对过时/矛盾点。
   - 按用户要求选择输出策略：**仅输出报告** / `append_doc` 写入 `logDocId`（《知识库维护与巡检日志》） / 新建 `docStatus: "draft"` 待确认草稿；**绝不静默覆写 `effective` 基线**。
