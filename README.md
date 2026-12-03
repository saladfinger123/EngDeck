# EngDeck

<img src="public/icon-192.png" alt="EngDeck" width="72" height="72" />

EngDeck 是可自托管的工程项目管理、知识库与原生 MCP 工作台，用 `KEY-N` 编号跟踪任务与人机交接，界面提供简体中文和英文。

## 功能

- 任务与批量处理。可指定确认人、下一步行动、等待方和跟进日期，进展与评论分开，结项时留下结果和依据。列表支持多选批量修改状态/负责人/跟进日期、`.xlsx` 导出及带预检的 Excel 批量导入，详情支持子任务、依赖、交接和自定义字段。
- 跟进工作台与通知。首页工作台内置“今日/逾期应跟进”与“等待外部方”队列及等待天数统计；新增跟进记录会向相关成员发送站内通知，并支持按日触发的 `task.daily_digest` 每日跟进摘要 Webhook。
- 视图。项目提供列表、看板、时间线和日历。看板支持拖拽调整状态与排序，时间线和日历支持拖拽改期。时间线可按日、周、月缩放，另有里程碑、工时和周报。
- 知识库。按组织、部门和项目分空间，带文档树和富文本编辑器，编辑器支持图片和任务列表。文档可与任务互链。
- 协作。提供动态、消息收件箱，以及覆盖任务、项目和文档的全局搜索。用户角色为超级管理员和员工，项目成员角色为负责人、管理员、成员和查看者。
- REST、MCP 与权限边界。界面使用的 REST API 位于 `/api/v1`，也可在侧栏创建 API 密钥后调用；API 密钥支持 `read_only`、`standard`、`full` 三级权限与可选的项目白名单限制。应用内提供原生 MCP 端点 `/api/mcp`，智能体在密钥权限范围内工作，并在动态中全程留痕（`通过 Agent`）。

## 用 Docker 启动

本仓库为公开自托管项目，可直接克隆或通过 Docker Compose 部署。

```bash
git clone https://github.com/saladfinger123/EngDeck.git engdeck
cd engdeck
docker compose up -d --build
```

浏览器打开 [http://localhost:4317](http://localhost:4317)。

主机端口默认 `4317`，映射到容器内的 `3000`，可用 `APP_PORT` 覆盖。每次启动会应用尚未执行的数据库迁移。

第一次在用户表为空时启动，会写入管理员账号和默认任务配置。用户名和初始口令写在 [`src/db/seed.ts`](src/db/seed.ts) 的空库初始化里，源码没有用环境变量覆盖这两项，请查看该文件中的当前配置。登录后在个人设置里修改密码。若 `SEED_DEMO` 不是 `false`，还会写入演示数据；演示账号同样只在这个文件里，不能用环境变量覆盖。

真实部署要修改数据库凭据，并将 `SEED_DEMO` 设为 `false`。通过 HTTPS 提供服务时，将 `COOKIE_SECURE` 设为 `true`。

## 本地开发

本地开发使用 pnpm 10 和 PostgreSQL。

```bash
pnpm install
cp .env.example .env
# 配置 .env 中的 DATABASE_URL 后启动
pnpm dev
```

开发服务监听 [http://localhost:4317](http://localhost:4317)，`pnpm start` 使用同一端口。启动时会迁移数据库，并在用户表为空时写入种子数据。

`pnpm typecheck` 只做 TypeScript 检查。中英文案 key 是否一致由 `pnpm check:i18n` 核对。

## 接入 MCP

应用内提供 MCP 服务，HTTP 端点为 `POST /api/mcp`，使用 API 密钥，不必另行部署进程。仅支持 stdio 的客户端使用 [`mcp-bridge/`](mcp-bridge/) 中的桥接脚本 `mcp-bridge/engdeck-mcp.mjs`（同时保留 `mcp-bridge/vertex-mcp.mjs` 兼容旧配置），要求 Node.js 18 及以上（推荐 20+）。这只是桥接脚本的要求，不是 Docker 或 `pnpm dev` 的同一项约束。

对接本机开发服务或 Compose 发布端口时，请显式设置 `ENGDECK_URL=http://localhost:4317`（或 `--url`；同时向后兼容 `VERTEX_URL`、`TRAIL_URL`、`PROJECTY_URL` 以及 `VERTEX_API_KEY` 等环境变量）。未设置时，脚本回退到 `http://localhost:3000`，这是容器内部端口，不是主机上的 `4317`。

```bash
ENGDECK_URL=http://localhost:4317 ENGDECK_API_KEY="你的API密钥" node mcp-bridge/engdeck-mcp.mjs
```

## 相关配置与源码

仓库没有单独的用户文档。配置和实现入口如下：

- [`docker-compose.yml`](docker-compose.yml)
- [`.env.example`](.env.example)（本地环境变量模板；Compose 不会把它当作应用的完整配置）
- [`src/db/seed.ts`](src/db/seed.ts)（空库种子）
- [`src/app/api/v1/`](src/app/api/v1/)（REST 路由）
- [`src/server/mcp/tools/`](src/server/mcp/tools/)（MCP 工具）
- [`mcp-bridge/`](mcp-bridge/)（stdio 桥接脚本）
- [`skills/engdeck/`](skills/engdeck/)（Agent Skill：EngDeck 使用技巧、催办工作流与 MCP 协同规范）

## Agent Skill

仓库内置 [`skills/engdeck/`](skills/engdeck/)（当前 `v1.7.0`），封装了 EngDeck 每日催办队列、3 级主/子任务 WBS、工程化知识库（LLM Wiki 巡检/反向引用/结项沉淀）、Excel 往返与 MCP Agent 操作规范。

- **通过 CLI 安装**：

```bash
npx skills add https://github.com/saladfinger123/EngDeck --skill engdeck
```

- **手动安装**：将仓库内的 [`skills/engdeck/`](skills/engdeck/) 整目录复制到你的 Agent 全局技能目录（例如 `~/.gemini/config/skills/engdeck/`、`~/.claude/skills/engdeck/` 或 `~/.agents/skills/engdeck/`）。

站内同步内置 [`/guide`](src/app/(app)/guide/page.tsx) 使用说明页面（中英双语、页内检索与场景直达）。

数据位于 Docker 卷 `pgdata`（数据库）和 `uploads`（本地附件）。两者都要备份。若已设置 `S3_BUCKET`，改在存储桶一侧备份附件。
