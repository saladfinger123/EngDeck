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
| `standard` | 允许非破坏性读写；拦截 `destructive` 与 `adminOnly` 工具 | 禁止 `DELETE`；禁止 `/api/v1/(users\|departments\|config\|webhooks)` | 邮件/纪要自动落跟进、周报生成、日常助手（推荐默认） |
| `full` | 继承绑定用户的完整权限 | 继承绑定用户的完整权限 | 超级管理员批处理或需要删除/系统配置的自动化任务 |

- 所有模式均可叠加 **项目白名单（`allowedProjectIds`）**，与用户自身可见项目取交集。
- 无论使用何种权限，所有经 API Key 发起的变更在站内动态、变更日志、评论、跟进与结项记录中均会附带 `viaAgent: true`（「通过 Agent」）标记。

---

## 3. MCP 工具按领域速查

### 上下文与工作台
- `whoami`：查看当前密钥绑定用户与权限上下文
- `get_dashboard`：拉取工作台统计与待办队列摘要
- `list_projects` / `get_project` / `get_project_activity`：查询可见项目详情与项目动态

### 任务、跟进与结项
- `list_task_options`：获取全系统 `statuses`（含 `category`）、`types`、`priorities` 的精确 `key`
- `search_tasks`：按 `scope`、`query`（含 `KEY-N`）、`project`、`status`、`assignee`、`state`、`due`、`followUp`、`sort` 检索任务
- `get_task`：获取单任务全量字段、最新进展与历史结项记录
- `create_task` / `update_task`：创建或局部更新任务（传 `null` 清空可选字段；支持 `waitingSince`、`waitingOn`、`nextFollowUpDate`、`nextAction`、`completionCriteria`）
- `move_task`：在看板流转状态并重排位置；移入关闭列必须传 `closure: { result, evidence? }`
- `list_task_follow_ups` / `add_task_follow_up`：读取历史进展或追加 Markdown 格式跟进记录，同时刷新下一步行动/等待对象/下次跟进日
- `list_task_closures` / `get_task_history`：查看结项依据与字段级变更审计
- `delete_task`：软删除任务（标记为 `destructive`）

### 子任务、依赖、交接与自定义字段
- `list_subtasks` / `list_dependencies` / `add_dependency` / `remove_dependency`
- `list_handoffs` / `create_handoff` / `respond_handoff` / `withdraw_handoff`
- `list_labels` / `get_task_labels` / `set_task_labels`（另有 `create_label` / `update_label` / `delete_label`）
- `list_custom_fields` / `get_task_custom_fields` / `set_task_custom_fields`（另有管理员创建/修改/删除自定义字段工具）
- `list_milestones` / `get_milestone` / `create_milestone` / `update_milestone` / `delete_milestone`

### 知识库、协作、周报与工时
- `list_doc_spaces` / `list_doc_tree` / `list_docs` / `search_docs` / `get_doc`
- `create_doc` / `update_doc` / `delete_doc` / `set_doc_flag`（收藏/关注）
- `list_task_docs` / `link_task_doc` / `unlink_task_doc` / `list_doc_tasks`（任务与文档双向互链）
- `list_comments` / `add_comment`
- `list_attachments` / `upload_attachment` / `download_attachment` / `delete_attachment`
- `list_weekly_reports` / `weekly_report_draft` / `upsert_weekly_report`
- `list_task_work_logs` / `list_project_work_logs` / `log_work` / `update_work_log` / `delete_work_log`

### 管理端（`adminOnly`）
- `list_users` / `list_departments` / `create_user` / `update_user` / `create_department`
- `create_project` / `update_project` / `archive_project` / `add_project_member` / `remove_project_member`

---

## 4. 可复用 Agent 工作流配方

### 配方 1：外部邮件 / 纪要自动归档到跟进记录
1. 调用 `search_tasks`（`project` + `query` 匹配编号或关键字），确认目标任务 `KEY-N` 是否已存在；若不存在且确认需建单，调用 `create_task`。
2. 调用 `get_task` 与 `list_task_follow_ups` 读取最近一条进展，避免重复记录同一封邮件。
3. 调用 `add_task_follow_up`，传入精简 `summary`、Markdown 格式 `detail`（含结论、来源主题/发件人/日期），并视邮件状态同步更新 `waitingOn` / `nextAction` / `nextFollowUpDate`。
4. 如邮件明确表示对方已签批或事项完结，调用 `move_task` 推进至复核或完成状态，并在 `closure.result` 中写明依据摘要。

### 配方 2：项目周报一键生成与落库
1. 调用 `weekly_report_draft(project, week)` 获取本周完成、进行中及下周到期任务。
2. 对重点阻塞项补充调用 `list_task_follow_ups` 提取最新卡点与外部等待方。
3. 按「本周核心交付 / 外部阻塞与催办 / 下周计划」整理为清晰 HTML 或文本段落，调用 `upsert_weekly_report` 写入或返回草稿供工程师审阅。

### 配方 3：带证据的任务结项
1. 若依据存储在知识库，先用 `search_docs` 或 `create_doc` 取得 `docId` 并调用 `link_task_doc` 关联。
2. 若依据为本地文件（如签字回执 PDF/截图），调用 `upload_attachment` 取得 `attachmentId`。
3. 调用 `move_task` 将状态切入 `done` 或 `cancelled`，在 `closure` 中填写 `result` 与对应 `evidence`。
