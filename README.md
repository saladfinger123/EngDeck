# Vertex

Self-hostable project management and knowledge base. Plan projects, track tasks with `KEY-N` numbering, reviewers and due dates, discuss in comments, and keep a field-by-field change history. The UI ships in Simplified Chinese and English and can be switched at any time. The product name is always **Vertex** (not translated). The wordmark sits beside the official folded-ribbon **V** mark (violet→cyan) on a squircle — dark-background mark in dark theme, light-squircle variant in light theme.

**Phase 1** (this release) covers the core loop:

- Username/password sign-in with httpOnly cookie sessions; roles: super admin and employee
- Dashboard: my open tasks, pending reviews, overdue, due in 7 days, done this week, upcoming tasks, review queue, recent projects, recent activity
- Tasks: scope tabs (assigned / created / reviewing / all), search by title or key, filters (project, status, open/closed, priority, type, assignee, due), sorting, pagination; task detail with inline editing, comments and change log
- Projects: create, edit, archive / restore, delete (archived only), members with roles (owner / admin / member / viewer), overview with progress and status breakdown, activity log
- Administration: users (create, edit, role, department, deactivate, reset password) and a department tree
- Personal settings: profile, password, language and theme (saved to the profile)
- Light / dark / system theme; responsive layout for desktop and mobile
- REST API under `/api/v1` (the same API the UI uses)

**Phase 2** adds project planning views:

- Project task views (list / board / timeline / calendar) with shared filters for assignee, label, milestone, type and priority
  - Board: drag cards between status columns or reorder within a column
  - Timeline (Gantt): day / week / month zoom, rows grouped by milestone, dependency arrows; drag a bar to move it or drag either end to change its start or due date
  - Calendar: month grid by due date with milestones; drag a task to another day to reschedule it
- Milestones tab: progress, dates, close / reopen
- Hours (工时) tab: log time against tasks, range and member filters, daily / per-member / per-task breakdowns; members tab shows open, overdue and 30-day hours per member
- Task detail: subtasks, dependencies (blocked by / blocks / relates, with cycle detection), labels, milestone, work log and custom fields
- Labels per project (in project settings) and global labels
- *Administration → Task configuration*: statuses, types, priorities (order, colors, categories, safe delete with replacement), custom fields (text, number, date, select, multi-select, user; global or per project)

**Phase 3** adds knowledge and collaboration:

- Knowledge base: document tree, Tiptap rich text, favorites / follows / recent, task–doc links
- Task handoffs with accept / reject / withdraw
- Weekly reports per project
- Activity stream, inbox (messages & notifications), global search

**Phase 4** adds integrations and operations:

- API keys (per user, shown once, optional expiry, revocable) for the REST API and MCP
- MCP server at `/api/mcp` so AI agents (Cursor, Claude Code, Claude Desktop, …) can manage projects and tasks as a user — see [Connect AI agents (MCP)](#connect-ai-agents-mcp)
- Webhooks with HMAC-SHA256 signatures, automatic retries and a delivery log
- Excel user import with a downloadable template and a dry-run preview
- Task attachments stored in the `uploads` volume or any S3-compatible bucket
- Backup and restore instructions

The database schema already includes the tables planned for later phases (milestones, work logs, labels, dependencies, custom fields, handoffs, weekly reports, wiki docs with favorites/follows/visits, notifications, messages, attachments, API keys, webhooks).

## Self-hosting with Docker

Requirements: Docker with Compose v2.

```bash
git clone <this repo> vertex && cd vertex
docker compose up -d --build
```

Open <http://localhost:4317> and sign in with **admin / admin123**. Change the password right away under *Settings*.

On every start the app applies pending database migrations. On the first start against an empty database it creates the default statuses, types, priorities and the admin account, plus demo departments, users (password `demo123`), projects and tasks.

Configuration (environment variables, e.g. in a `.env` file next to `docker-compose.yml`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_PORT` | `4317` | Host port for the web app |
| `POSTGRES_PASSWORD` | `projecty` | Database password — change it for real deployments |
| `SEED_DEMO` | `true` | Set to `false` to start with only the admin account |
| `COOKIE_SECURE` | `false` | Set to `true` when served over HTTPS |
| `TZ` | `Asia/Shanghai` | Time zone for "today", overdue and due-soon calculations |
| `APP_URL` | request host | Public base URL, used in the MCP setup snippets (e.g. `https://pm.example.com`) |
| `ATTACHMENT_MAX_MB` | `50` | Maximum size of one attachment |
| `S3_BUCKET` | — | Set to store attachments in an S3-compatible bucket instead of the `uploads` volume |
| `S3_ENDPOINT` | AWS | e.g. `http://minio:9000`, `https://<account>.r2.cloudflarestorage.com` |
| `S3_REGION` | `us-east-1` | Bucket region (`auto` for Cloudflare R2) |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | — | Credentials |
| `S3_FORCE_PATH_STYLE` | `true` | `false` for virtual-hosted–style URLs (`bucket.host`) |

To upgrade: `git pull && docker compose up -d --build` — migrations run automatically.

### Backups

All state lives in two Docker volumes: `pgdata` (the database) and `uploads` (attachments; empty when `S3_BUCKET` is set — back up the bucket with your provider's tools instead). Back up both, ideally from a nightly cron job:

```bash
mkdir -p backups
# Database: a consistent logical dump; safe while the app is running
docker compose exec -T db pg_dump -U projecty -Fc projecty > backups/projecty-$(date +%F).dump
# Attachments
docker compose run --rm --no-deps -v "$PWD/backups:/backup" --entrypoint sh app \
  -c 'tar czf /backup/uploads-$(date +%F).tar.gz -C /app uploads'
# Keep 14 days
find backups -type f -mtime +14 -delete
```

Restore into a fresh installation (same or newer Vertex version):

```bash
docker compose up -d db
docker compose exec -T db pg_restore -U projecty -d projecty --clean --if-exists < backups/projecty-2026-10-15.dump
docker compose run --rm --no-deps -v "$PWD/backups:/backup" --entrypoint sh app \
  -c 'tar xzf /backup/uploads-2026-10-15.tar.gz -C /app'
docker compose up -d
```

Copy backups off the server (object storage, another machine). Test a restore occasionally — a backup you have never restored is a hope, not a backup. Webhook secrets and API key hashes are part of the database dump, so protect backup files like the database itself.

## Local development

Requirements: Node.js 20.9+ (22 recommended), pnpm 10, PostgreSQL 14+.

```bash
pnpm install
cp .env.example .env            # edit DATABASE_URL if needed
# create the database, e.g.:
# createuser -s projecty && createdb -O projecty projecty
pnpm dev                        # http://localhost:4317
```

The dev server migrates and seeds the database on startup (see `src/instrumentation.ts`). Useful scripts:

| Script | What it does |
| --- | --- |
| `pnpm dev` | Dev server on port 4317 |
| `pnpm build` / `pnpm start` | Production build / server |
| `pnpm typecheck` | TypeScript check (includes i18n message keys) |
| `pnpm lint` | ESLint |
| `pnpm check:i18n` | Verifies `messages/zh-CN.json` and `messages/en.json` have identical keys |
| `pnpm db:generate` | Generate a SQL migration after editing `src/db/schema.ts` |
| `pnpm db:migrate` | Apply migrations and seed without starting the server |
| `pnpm db:studio` | Drizzle Studio |
| `pnpm mcp:smoke` | End-to-end MCP check against a running server (`VERTEX_URL`, `VERTEX_API_KEY`) |

To reset a local database: `psql "$DATABASE_URL" -c "drop schema public cascade; create schema public; drop schema if exists drizzle cascade;"` and restart the dev server.

### Project layout

```
src/
  app/(app)/          authenticated pages (dashboard, tasks, projects, admin, settings)
  app/login/          sign-in page
  app/api/v1/         REST API route handlers
  app/api/mcp/        MCP endpoint (Streamable HTTP)
  server/             auth, HTTP helpers and the service layer (all business logic + permissions)
  server/mcp/         MCP server and tool modules
  server/webhooks/    webhook queue, signing and delivery worker
  db/                 Drizzle schema, client, migrations runner and seed
  components/         shared UI (shadcn/ui primitives in components/ui)
  i18n/               next-intl config; locale = user profile → cookie → Accept-Language
messages/             zh-CN.json, en.json
drizzle/              generated SQL migrations
mcp-bridge/           dependency-free stdio ↔ HTTP bridge for local-only MCP clients
```

Stack: Next.js 16 (App Router), TypeScript, Tailwind CSS 4, shadcn/ui, PostgreSQL + Drizzle ORM, next-intl, next-themes.

## REST API

All endpoints live under `/api/v1` and return `{ "data": ... }` (lists may add `"meta"`), or `{ "error": { "code", "message", "details?" } }` with an HTTP status (`401 unauthorized`, `403 forbidden`, `404 not_found`, `409 conflict`, `422 validation_failed`).

Authentication: the session cookie set by `POST /api/v1/auth/login`, or `Authorization: Bearer <api key>` with a key created under **API keys** in the sidebar. A key acts as the user it belongs to, with the same permissions; changes made with a key are marked *via Agent* in the change log.

| Method & path | Description |
| --- | --- |
| `POST /auth/login`, `POST /auth/logout` | Sign in / out |
| `GET /me`, `PATCH /me`, `POST /me/password` | Current user, profile + `locale`/`theme`, change password |
| `GET /dashboard` | Counts, upcoming tasks, review queue, recent projects, activity |
| `GET /meta` | Statuses, types, priorities |
| `GET /tasks` | List. Query: `scope=assigned\|created\|reviewing\|all`, `q`, `project` (key or id), `status`, `type`, `priority` (comma-separated ids), `assignee` (id or `none`), `state=open\|closed\|all`, `due=overdue\|week\|none`, `sort=updated\|created\|due\|priority\|key`, `order`, `page`, `pageSize` |
| `POST /tasks` | Create (`projectId`, `title`, optional `description`, `statusId`, `typeId`, `priorityId`, `assigneeId`, `reviewerId`, `startDate`, `dueDate`, `estimateHours`) |
| `GET/PATCH/DELETE /tasks/{KEY-N or id}` | Read / update (any subset of fields) / soft-delete |
| `GET/POST /tasks/{task}/comments` | List / add comments |
| `PATCH/DELETE /comments/{id}` | Edit / delete own comment |
| `GET /tasks/{task}/activity` | Change log |
| `GET/POST /projects` | List (`status=active\|archived\|all`, `q`, `sort`) / create |
| `GET/PATCH/DELETE /projects/{key or id}` | Read / update / delete (must be archived first) |
| `POST /projects/{project}/archive`, `/restore` | Archive / restore |
| `GET/POST /projects/{project}/members`, `DELETE /projects/{project}/members/{userId}` | Members |
| `GET /projects/{project}/activity` | Project log (`limit`, `before`) |
| `GET /projects/{project}/board` | Tasks for the board / timeline / calendar with labels, subtask counts, blockers, logged hours, dependencies and milestones. Query: `q`, `assignee`, `label`, `milestone`, `type`, `priority`, `closedDays` |
| `GET /projects/{project}/workload` | Per-member open / overdue / done tasks and hours in the last 30 days |
| `GET/POST /projects/{project}/milestones`, `GET/PATCH/DELETE /milestones/{id}` | Milestones (`status=open\|closed` to close / reopen) |
| `GET/POST /projects/{project}/work-logs`, `GET/POST /tasks/{task}/work-logs`, `PATCH/DELETE /work-logs/{id}` | Work logs. Project list takes `from`, `to`, `user` and returns totals by member, task and day in `meta` |
| `GET/POST /projects/{project}/labels`, `GET/POST /labels`, `PATCH/DELETE /labels/{id}` | Project and global labels |
| `GET/PUT /tasks/{task}/labels` | Task labels (`{ "labelIds": [...] }`) |
| `GET/POST /tasks/{task}/subtasks` | Subtasks (POST takes the same body as `POST /tasks`) |
| `GET/POST /tasks/{task}/dependencies`, `DELETE /tasks/{task}/dependencies/{other}` | Dependencies (`{ "task": "PJ-4", "relation": "blocked_by\|blocks\|relates" }`) |
| `POST /tasks/{task}/move` | Board move: `{ "statusId", "orderedIds" }` sets the status and the column order |
| `PATCH /tasks/{task}/custom-fields`, `GET /projects/{project}/custom-fields` | Custom field values / definitions that apply to a project |
| `GET/POST /config/{kind}`, `PATCH/DELETE /config/{kind}/{id}`, `POST /config/{kind}/reorder` | Task configuration; `kind` = `statuses`, `types`, `priorities`, `custom-fields`. Writes require super admin; `DELETE` takes `?replaceWith=` for items in use |
| `GET/POST /users`, `GET/PATCH /users/{id}`, `POST /users/{id}/reset-password` | Users (writes require super admin) |
| `GET/POST /departments`, `PATCH/DELETE /departments/{id}` | Departments (writes require super admin) |
| `GET/POST /api-keys`, `DELETE /api-keys/{id}` | List (`all=true` for admins) / create (returns `secret` once) / revoke. Session only |
| `GET/POST /webhooks`, `GET/PATCH/DELETE /webhooks/{id}` | Webhooks (super admin). `PATCH {"rotateSecret": true}` issues a new secret |
| `POST /webhooks/{id}/test`, `GET /webhooks/{id}/deliveries` | Send a signed `ping` / delivery log (`status=all\|delivered\|pending\|failed`) |
| `POST /webhook-deliveries/{id}/redeliver` | Re-send a delivery |
| `GET/POST /tasks/{task}/attachments` | List / upload (`multipart/form-data`, field `file`) |
| `GET/DELETE /attachments/{id}` | Download (`?download=1` forces a download) / delete |
| `GET /users/import-template?locale=zh-CN\|en` | Excel template for user import |
| `POST /users/import` | `multipart/form-data`: `file`, `dryRun` (`true` validates only), `defaultPassword` |
| `GET /health` | Liveness + database check |

Example:

```bash
curl -c jar -H 'content-type: application/json' \
  -d '{"username":"admin","password":"admin123"}' http://localhost:4317/api/v1/auth/login
curl -b jar 'http://localhost:4317/api/v1/tasks?scope=assigned&due=week'
curl -b jar -X PATCH -H 'content-type: application/json' \
  -d '{"statusId":2}' http://localhost:4317/api/v1/tasks/PJ-3
```

## Connect AI agents (MCP)

Vertex ships a [Model Context Protocol](https://modelcontextprotocol.io) server inside the app — nothing extra to deploy. Agents can search, create and update tasks, comment, manage projects and members, read the dashboard, and (for administrators) manage users and departments. There is no built-in AI assistant; you bring your own agent.

- **Endpoint:** `https://<your-host>/api/mcp` (Streamable HTTP, stateless)
- **Auth:** `Authorization: Bearer <API key>`. Create a key under **API keys** in the sidebar; it is shown only once. The page also shows ready-to-paste snippets with your host and new key filled in.
- **Permissions:** the agent acts as the key's user — it sees only their projects, viewers stay read-only, and admin-only tools are hidden from non-admin keys. Every change is recorded in the change log and badged *via Agent*. Tip: create a dedicated user (e.g. `bot`) and, as an admin, bind a key to it to keep agent work separate.

**Cursor** — `~/.cursor/mcp.json` (or `.cursor/mcp.json` in a repository):

```json
{
  "mcpServers": {
    "vertex": {
      "url": "https://pm.example.com/api/mcp",
      "headers": { "Authorization": "Bearer pj_your_key" }
    }
  }
}
```

**Claude Code:**

```bash
claude mcp add --transport http vertex https://pm.example.com/api/mcp \
  --header "Authorization: Bearer pj_your_key"
```

**Claude Desktop** only starts local (stdio) servers, so use the bundled bridge in [`mcp-bridge/`](mcp-bridge/) — a single dependency-free Node.js 18+ script. Copy that folder to the machine running Claude Desktop and add to `claude_desktop_config.json` (*Settings → Developer → Edit Config*):

```json
{
  "mcpServers": {
    "vertex": {
      "command": "node",
      "args": ["/path/to/mcp-bridge/vertex-mcp.mjs"],
      "env": { "VERTEX_URL": "https://pm.example.com", "VERTEX_API_KEY": "pj_your_key" }
    }
  }
}
```

The same bridge works for any stdio-only client: `VERTEX_URL=… VERTEX_API_KEY=… node mcp-bridge/vertex-mcp.mjs` (or `npx -y ./mcp-bridge`, or `--url`/`--key` flags). Older `TRAIL_*` / `PROJECTY_*` env names still work as aliases.

**Tools**

| Area | Tools |
| --- | --- |
| You | `whoami`, `get_dashboard` (counts, upcoming, review queue) |
| Projects | `list_projects`, `get_project`, `create_project`, `update_project`, `archive_project` (also restores), `add_project_member`, `remove_project_member`, `get_project_activity` |
| Tasks | `list_task_options`, `search_tasks` (scope, text/key, project, status, priority, type, assignee, open/closed, due window, sort, paging), `get_task`, `create_task` (incl. subtasks via `parent`), `update_task`, `delete_task`, `get_task_history` |
| Comments & files | `list_comments`, `add_comment`, `list_attachments` |
| People | `list_users`, `list_departments`; admin only: `create_user`, `update_user` (incl. deactivate), `create_department` |

Tools take human-friendly references: task keys (`PJ-12`), project keys, usernames or `me`, and status/type/priority keys such as `in_progress` or `high`. Tool descriptions are in English; data is returned as stored.

Verify a deployment end to end with the official MCP client: `VERTEX_URL=http://localhost:4317 VERTEX_API_KEY=pj_… pnpm mcp:smoke` (lists tools, creates, updates and comments on a task).

**Adding tools** (developers): tools live in `src/server/mcp/tools/`. Create `tools/<module>.ts` exporting an array of `defineTool({ name, title, description, input, run })` that call the module's service functions (which enforce permissions and write the change log), then spread it into `allTools` in `tools/index.ts`. Set `adminOnly`, `readOnly` or `destructive` as appropriate.

## Webhooks

Super admins configure webhooks under **Administration → Webhooks**: a payload URL, optional project scope, and the events to send (or *All events*, which also covers events added later). Event names are `<entity>.<action>`, e.g. `task.created`, `task.updated`, `task.commented`, `task.attachment_added`, `project.archived`, `project.member_added`, `user.created`, `department.updated`.

Each delivery is a `POST` with a JSON body:

```json
{
  "id": "6c1f…", "event": "task.updated", "occurredAt": "2026-10-15T08:30:00.000Z", "deliveryId": 42,
  "viaAgent": true,
  "actor": { "id": 3, "username": "zhangsan", "displayName": "张三" },
  "project": { "id": 1, "key": "PJ", "name": "Vertex" },
  "entity": { "type": "task", "id": 12, "key": "PJ-12", "title": "Ship webhooks" },
  "changes": [{ "field": "status", "from": { "id": 1, "label": "To do" }, "to": { "id": 2, "label": "In progress" } }],
  "meta": null
}
```

Headers: `X-Vertex-Event`, `X-Vertex-Delivery`, `X-Vertex-Timestamp` (Unix seconds) and `X-Vertex-Signature: sha256=<hex>` — an HMAC-SHA256 of `"<timestamp>.<raw body>"` keyed with the webhook's signing secret. (Previous `X-Trail-*` and `X-Projecty-*` header names are no longer sent — update receivers accordingly.) Verify it and reject old timestamps:

```js
const expected = "sha256=" + crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
const valid = crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) && Math.abs(Date.now() / 1000 - timestamp) < 300;
```

Any 2xx response counts as delivered. Otherwise (non-2xx, timeout after 10 s, network error) the delivery is retried after 30 s, 2 min, 10 min, 1 h and 6 h — 6 attempts in total. Events are queued in the same database transaction as the change itself, so nothing is sent for changes that roll back and nothing is lost on restart. The delivery log keeps 30 days of requests and responses and lets you redeliver; *Send test* sends a signed `ping`.

## Permissions

- **Super admin**: everything, including user and department management and all projects.
- **Employee**: sees projects they are a member of. Members can create and edit tasks and comment; viewers are read-only; project owners/admins manage settings, members, archive and delete. Anyone can create a project and becomes its owner.

## Roadmap

- Phase 2 — Kanban, Gantt timeline, calendar, milestones, work logs, subtasks & dependencies, labels, type & custom-field configuration
- Phase 3 — Knowledge base (document tree, Tiptap editor, favorites/follows/recent), task–doc links, handoffs, weekly reports, activity stream, messages & notifications, global search
- Phase 4 — API key UI, webhooks, MCP server (`/api/mcp`), Excel user import, attachments, backup docs ✓
