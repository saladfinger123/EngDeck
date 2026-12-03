# EngDeck 筛选视图、Excel 往返、周报汇总与 Webhook 指引 (v1.7.0)

## 1. 任务列表 URL Query 速查

全局 `/tasks` 与项目任务列表共用一套 URL Query 参数，可用于收藏常用催办视图或供外部通知深链直达：

| 参数 | 可选值示例 | 作用说明 |
| :--- | :--- | :--- |
| `scope` | `assigned` / `created` / `reviewing` / `all` | 视角范围：我负责的 / 我创建的 / 我确认的 / 全部 |
| `state` | `open` / `closed` / `all` | 完成情况（未传入具体 `status` 时生效，默认 `open`） |
| `status` | 状态 ID（逗号分隔） | 按具体状态筛选，优先级高于 `state` |
| `project` | 项目 Key 或 ID | 仅 `/tasks` 全局列表使用 |
| `discipline` | 专业编码（如 `electrical`） | 按工程专业筛选（对齐 `list_disciplines`） |
| `externalPartyId` | 外部责任方 ID | 按关联的外部方档案筛选 |
| `level` | `all` / `top` / `sub` | 任务层级筛选：全部 / 仅主任务 / 仅子任务（`/tasks`） |
| `parent` | `KEY-N` 或数字 ID | 按所属主任务筛选（支持 API / MCP / 列表参数） |
| `hierarchy` | `1` / `0` | 项目列表树形开关：默认展开层级（`1`），传 `0` 切为平铺（项目任务页） |
| `due` | `overdue` / `week` / `none` | 截止日期：已逾期 / 7 天内 / 未设置 |
| `followUp` | `due` / `overdue` / `today` / `week` / `none` | 跟进日期：`due` 表示今日及逾期应跟进（对齐首页队列） |
| `waiting` | `true` / `false` | 外部等待筛选：`true` 命中已填 `waitingOn` 或 `waitingSince` 的任务 |
| `sort` | `updated` / `created` / `due` / `followUp` / `priority` / `key` | 排序字段；`due` / `followUp` / `key` 默认升序 |
| `q` | 关键词或 `KEY-N` | 匹配编号、标题、描述或跟进记录 |

### 1.1 已保存视图（Saved Views）与自定义列
- `/tasks` 与项目列表均支持通过工具栏 **Saved Views** 保存当前筛选条件、排序、分组与显示列（含项目自定义字段 `customFieldKeys`），后端接口：`GET/POST /api/v1/saved-views`、`GET/PATCH/DELETE /api/v1/saved-views/[id]`。
- 普通成员可管理个人视图；项目 Owner/Admin 或全局管理员可勾选 `isShared: true` 将视图共享给全项目成员。
- 项目任务表支持在列选择器中勾选任意项目自定义字段，并在窄屏启用横向滚动 + 首列 `KEY-N` 粘性固定。

常用直达链接示例：
- 今日及逾期必跟进清单：`/tasks?scope=all&followUp=due&sort=followUp`
- 等待外部方台账（含全部成员）：`/tasks?scope=all&waiting=true`
- 仅查看全部顶层主任务：`/tasks?scope=all&level=top`
- 项目看板 / 时间线 / 日历：`/projects/<KEY>?view=board`、`?view=timeline`、`?view=calendar`

---

## 2. Excel（`.xlsx`）Key Upsert 与自定义字段往返规范

### 2.1 导出（`GET /api/v1/tasks/export`）
- 与当前筛选条件及语言环境（`locale=zh-CN` / `en`）完全同步，单次上限 `5000` 条。
- 基础列包含：`Key`（`KEY-N`）、**所属主任务**（`Parent`，填父任务 `KEY-N`）、项目、标题、状态、类型、优先级、**专业**（`Discipline`）、负责人、确认人、**最新进展**（`Latest Progress`）、**新增跟进**（`New Follow-Up`，导出的空白列供填表回传追加跟进）、下一步行动、等待对象、等待天数、下次跟进日期、截止日期、关闭结果。
- **单项目自定义字段往返**：当传入单项目筛选（`project=<KEY>`）时，自动在末尾追加该项目所有启用中 `custom_field_defs` 列，表头带确定性后缀 `<Name> [CF:<key>]`（如 `Doc No. [CF:doc_no]`）。
- 文本单元格自动对 `=` / `+` / `-` / `@` 前缀做安全转义，防止 Excel 公式注入。

### 2.2 导入模板与 Key Upsert 预检（`GET/POST /api/v1/tasks/import`）
- **项目级模板下载**：`GET /api/v1/tasks/import?project=<KEY>&locale=zh-CN|en` 生成带 `Key`、`Discipline`、`New Follow-Up` 及该项目全部 `[CF:<key>]` 列的 `.xlsx` 导入模板。
- **文件限制**：最大 `10 MB`，单次最多 `1000` 行；新建行时 `Title`（标题）为必填列，更新行可仅填写 `Key` + 需变更列或 `New Follow-Up`。
- **Key Upsert 规则**：
  - `Key` 留空 → `action: "create"`（新建任务）；
  - 填写同项目活跃任务 `KEY-N` → `action: "update"`（比对常规字段、`[CF:<key>]` 自定义字段与非空 `New Follow-Up`；若全部无变化且无新跟进则标记 `action: "unchanged"`；若任务不存在或属于其他项目则报错 `task_not_found`）。
- **表头别名识别**：自动匹配中英文表头（大小写不敏感），例如：
  - `Key` / `任务编号` / `编号`
  - `Parent` / `所属主任务` / `父任务`（填同项目内已存在的 `KEY-N`）
  - `Title` / `标题` / `任务标题` / `名称`、`Discipline` / `专业`
  - `Status` / `状态`、`Type` / `类型`、`Priority` / `优先级`
  - `Assignee` / `负责人` / `执行人`、`Confirmer` / `确认人` / `审核人`
  - `Start Date` / `开始日期`、`Due Date` / `截止日期`、`Next Follow-Up Date` / `下次跟进日期`
  - `Next Action` / `下一步行动`、`Waiting On` / `等待对象`、`Estimate Hours` / `预估工时`
  - `New Follow-Up` / `新增跟进`（非空时导入后自动追加为跟进记录）
  - 自定义字段列：`<任意名称> [CF:<key>]` 或 `CF:<key>`
- **预检输出与层级规则**：预检（`dryRun: true`）返回汇总 `{ created, updated, unchanged, followUpsAdded, errors }` 及逐行 `changes: [{ field, from, to }]` 差异预览；挂载父任务若不存在报 `parent_unknown`，超过 **3 级**嵌套报 `parent_depth_exceeded`。正式导入（`dryRun: false`）执行真实任务创建/更新（触发变更日志、通知与 Webhook）、自定义字段写入及跟进追加。

---

## 3. Webhook 订阅、消息格式与安全验签

### 3.1 消息格式（`WEBHOOK_FORMATS`）
创建或更新 Webhook（`/admin/webhooks` 或 `/api/v1/webhooks`）时可指定 `format`：
- `generic_json`（默认）：发送完整标准化事件 JSON 载荷，适合自建接收服务或 n8n / Dify / 自动化编排。
- `wecom_markdown`：原生企业微信群机器人 Markdown 格式（`{ msgtype: "markdown", markdown: { content } }`），自动排版普通事件、`task.daily_digest` 摘要与 `via Agent` 标记。
- `feishu_card`：原生飞书自定义机器人交互卡片格式（`{ msg_type: "interactive", card: { header: { title, template }, elements } }`），按事件类型配色（`blue` / `turquoise` / `orange`）并呈现关键字段与 `task.daily_digest` 计数。

### 3.2 扩展事件列表（`WEBHOOK_EVENT_GROUPS`）
- **task**：`task.created`、`task.updated`、`task.deleted`、`task.imported`、`task.commented`、`task.attachment_added`、`task.attachment_removed`、`task.follow_up_added`、`task.closure_recorded`、`task.daily_digest`（每日摘要定时推送，含 `overdue`、`followUpDue`、`waiting`、`waitingWarn`、`waitingEscalate` 计数与含 `waitingDays` / `waitingSlaLevel` 的明细）
- **handoff**：`handoff.created`、`handoff.responded`
- **doc**：`doc.created`、`doc.updated`、`doc.deleted`、`doc.restored`
- **proposal**：`proposal.created`、`proposal.applied`
- **project / user / department**：项目、用户与部门生命周期事件（或订阅 `*` 通配）

### 3.3 验签头与兼容约定
EngDeck 出站 Webhook 请求携带 HMAC-SHA256 签名与防重放时间戳（签名基于**实际发送的序列化 JSON 请求体**计算）：
- 主请求头：`X-EngDeck-Event`、`X-EngDeck-Delivery`、`X-EngDeck-Timestamp`、`X-EngDeck-Signature`
- 过渡兼容头：同时发送对应 `X-Vertex-*` 请求头，方便旧接收端平滑迁移。
- 验签方法：计算 `"sha256=" + HMAC_SHA256(secret, "${timestamp}.${rawBody}")`，校验时间窗口（如 300 秒内）并使用恒定时间比较 `crypto.timingSafeEqual`。

---

## 4. 项目工作周、周报汇总、工作流门禁、WBS 模板与通知偏好

- **项目工作周与项目级周报汇总**：
  - 项目配置 `weekStartDay`（`1` = 周一默认，`0` = 周日，适配中东等周日至周四工作周），影响 `listWeeklyReports`、`weeklyReportDraft`、`upsertMyWeeklyReport` 与 `projectWeeklyRollup`。
  - 汇总接口：`GET /api/v1/projects/[project]/weekly-reports/rollup?week=YYYY-MM-DD&format=json|md|xlsx&locale=zh-CN|en`（返回完成/在办/逾期/等待计数、总工时、分专业 `byDiscipline`、分成员 `byMember`、风险列表 `risks` 与 Markdown，支持直接下载 `.md` 与 `.xlsx`）。
- **工作流门禁（`workflowRules`）与前置依赖延期风险（`dependencyRisk`）**：
  - 项目可在设置中配置 `workflowRules`：`requireReviewerOnReview`（进入复核前须指定确认人）、`requireEvidenceOnReview`（进入复核/关闭需满足证据要求）、`requiredCustomFieldsByType`（按任务类型强制必填自定义字段），违背时在服务端返回结构化错误码 `workflow_gate_reviewer_required` / `workflow_gate_evidence_required` / `workflow_gate_custom_field_required`。
  - 任务 DTO 自动聚合 `dependencyRisk`（`predecessor_overdue` / `predecessor_after_due` / `predecessor_after_start`），在看板、时间线与依赖详情页预警提示。
- **WBS 任务模板与周期调度**：
  - REST 接口：`GET/POST /api/v1/task-templates`、`GET/PATCH/DELETE /api/v1/task-templates/[id]`、`POST /api/v1/task-templates/[id]/apply`（组织级 `projectId: null` 模板仅超级管理员可管）。
  - 支持最多 3 级 `tempId`/`parentTempId` 父子嵌套、`startOffsetDays`/`dueOffsetDays` 相对工期偏移，以及可选 `recurrence`（`daily` / `weekly` / `monthly`，服务端以 `pg_try_advisory_xact_lock` 保障幂等定时实例化）。
- **个人通知偏好（`notificationPrefs`）**：
  - 用户可通过 `/settings` 或 `PATCH /api/v1/me` 提交 `notificationPrefs: { disabledTypes }`，按 `NOTIFICATION_TYPES`（`task_assigned`、`task_review`、`task_commented`、`comment_mentioned`、`comment_replied`、`task_follow_up`、`handoff_received`、`handoff_accepted`、`handoff_rejected`、`doc_updated`）精细控制站内通知投递。
- **外部责任方 SLA、AI 提案队列与知识库生命周期接口**：
  - 外部方与催办清单：`/api/v1/external-parties`（CRUD）、`GET /api/v1/external-parties/chase-list?projectRef=...&locale=zh-CN|en&minWaitingDays=0`。
  - AI 提案队列：`POST /api/v1/proposals`、`GET /api/v1/proposals`、`GET/PATCH/DELETE /api/v1/proposals/[id]`、`POST/PATCH /api/v1/proposals/batch`。
  - 知识库回收站、导出与模板：`GET /api/v1/docs/trash`、`POST /api/v1/docs/[id]/restore`、`GET /api/v1/docs/[id]/export?format=md&includeChildren=true`、`GET /api/v1/docs?scope=org`。
