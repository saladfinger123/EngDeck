# EngDeck 筛选视图、Excel 往返与 Webhook 指引

## 1. 任务列表 URL Query 速查

全局 `/tasks` 与项目任务列表共用一套 URL Query 参数，可用于收藏常用催办视图或供外部通知深链直达：

| 参数 | 可选值示例 | 作用说明 |
| :--- | :--- | :--- |
| `scope` | `assigned` / `created` / `reviewing` / `all` | 视角范围：我负责的 / 我创建的 / 我确认的 / 全部 |
| `state` | `open` / `closed` / `all` | 完成情况（未传入具体 `status` 时生效，默认 `open`） |
| `status` | 状态 ID（逗号分隔） | 按具体状态筛选，优先级高于 `state` |
| `project` | 项目 Key 或 ID | 仅 `/tasks` 全局列表使用 |
| `level` | `all` / `top` / `sub` | 任务层级筛选：全部 / 仅主任务 / 仅子任务（`/tasks`） |
| `parent` | `KEY-N` 或数字 ID | 按所属主任务筛选（支持 API / MCP / 列表参数） |
| `hierarchy` | `1` / `0` | 项目列表树形开关：默认展开层级（`1`），传 `0` 切为平铺（项目任务页） |
| `due` | `overdue` / `week` / `none` | 截止日期：已逾期 / 7 天内 / 未设置 |
| `followUp` | `due` / `overdue` / `today` / `week` / `none` | 跟进日期：`due` 表示今日及逾期应跟进（对齐首页队列） |
| `waiting` | `true` / `false` | 外部等待筛选：`true` 命中已填 `waitingOn` 或 `waitingSince` 的任务 |
| `sort` | `updated` / `created` / `due` / `followUp` / `priority` / `key` | 排序字段；`due` / `followUp` / `key` 默认升序 |
| `q` | 关键词或 `KEY-N` | 匹配编号、标题或描述 |

常用直达链接示例：
- 今日及逾期必跟进清单：`/tasks?scope=all&followUp=due&sort=followUp`
- 等待外部方台账（含全部成员）：`/tasks?scope=all&waiting=true`
- 仅查看全部顶层主任务：`/tasks?scope=all&level=top`
- 项目看板 / 时间线 / 日历：`/projects/<KEY>?view=board`、`?view=timeline`、`?view=calendar`

---

## 2. Excel（`.xlsx`）导出与批量导入规范

### 2.1 导出（`GET /api/v1/tasks/export`）
- 与当前筛选条件及语言环境（`locale=zh-CN` / `en`）完全同步，单次上限 `5000` 条。
- 导出包含 **16 列**：`KEY-N`、**所属主任务**（`Parent`，第 2 列，填父任务 `KEY-N`）、项目、标题、状态、类型、优先级、负责人、确认人、最新进展、下一步行动、等待对象、等待天数、下次跟进日期、截止日期、关闭结果。
- 文本单元格自动对 `=` / `+` / `-` / `@` 前缀做安全转义，防止 Excel 公式注入。

### 2.2 导入与预检（`POST /api/v1/tasks/import`）
- **文件限制**：最大 `10 MB`，单次最多 `1000` 行；`title`（标题）为必填列。
- **表头别名识别**：自动匹配中英文表头（大小写不敏感），例如：
  - `Parent` / `所属主任务` / `父任务`（填同项目内已存在的 `KEY-N`）
  - `Title` / `标题` / `任务标题` / `名称`
  - `Status` / `状态`、`Type` / `类型`、`Priority` / `优先级`
  - `Assignee` / `负责人` / `执行人`、`Confirmer` / `确认人` / `审核人`
  - `Start Date` / `开始日期`、`Due Date` / `截止日期`、`Next Follow-Up Date` / `下次跟进日期`
  - `Next Action` / `下一步行动`、`Waiting On` / `等待对象`、`Estimate Hours` / `预估工时`
- **层级与预检规则**：若填写了不存在/跨项目的父任务将报 `parent_unknown`；若挂载后深度超过 **3 级**将报 `parent_depth_exceeded`。建议先下载系统生成的模板再填表并执行「预检」。

---

## 3. Webhook 订阅与安全验签

### 3.1 核心事件
- 任务事件：`task.created`、`task.updated`、`task.commented`、`task.follow_up_added`、`task.closure_recorded`、`task.deleted`、`task.daily_digest`（每日摘要定时推送，含 `overdue`、`followUpDue`、`waiting` 三类计数与明细）
- 协作与文档事件：交接单流转、文档创建/更新/删除/修订、项目成员与里程碑变更（或订阅 `*` 通配）。

### 3.2 验签头与兼容约定
EngDeck 出站 Webhook 请求携带 HMAC-SHA256 签名与防重放时间戳：
- 主请求头：`X-EngDeck-Event`、`X-EngDeck-Delivery`、`X-EngDeck-Timestamp`、`X-EngDeck-Signature`
- 过渡兼容头：同时发送对应 `X-Vertex-*` 请求头，方便旧接收端平滑迁移。
- 验签方法：计算 `"sha256=" + HMAC_SHA256(secret, "${timestamp}.${rawBody}")`，校验时间窗口（如 300 秒内）并使用恒定时间比较 `crypto.timingSafeEqual`。
