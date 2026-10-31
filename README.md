# Vertex

Self-hostable project management and knowledge base. Plan projects, track tasks with `KEY-N` numbering, optional confirmers, next actions, waiting parties and follow-up dates, record progress separately from discussion, and keep closure results with supporting evidence. The UI ships in Simplified Chinese and English and can be switched at any time. The product name is always **Vertex** (not translated). The wordmark sits beside the official folded-ribbon **V** mark (violet→cyan) on a squircle — dark-background mark in dark theme, light-squircle variant in light theme.

- [Features](#features)
- [Self-hosting with Docker](#self-hosting-with-docker) · [Backups](#backups)
- [Local development](#local-development)
- [REST API](#rest-api)
- [Connect AI agents (MCP)](#connect-ai-agents-mcp)
- [Webhooks](#webhooks)
- [Permissions](#permissions)

## Features

**Work and tasks**

- Dashboard: my open tasks, pending reviews, overdue, due in 7 days, done this week, upcoming tasks, review queue, recent projects, recent activity
- Tasks: scope tabs (assigned / created / reviewing / all), search by title or key, filters (project, status, open/closed, priority, type, assignee, due), sorting, pagination
- Task detail: inline editing, next action, waiting party, completion criteria, append-only follow-ups, closure history, comments, change log, subtasks, dependencies (blocked by / blocks / relates, with cycle detection), labels, milestone, work log, custom fields, attachments, linked docs and handoffs
- Task handoffs: hand a task to a colleague with notes; they accept or reject, and you can withdraw

**Projects**

- Create, edit, archive / restore, delete (archived only); members with roles (owner / admin / member / viewer); overview with progress and status breakdown; activity log
- Task views (list / board / timeline / calendar) with shared filters for assignee, label, milestone, type and priority
  - Board: drag cards between status columns or reorder within a column
  - Timeline (Gantt): day / week / month zoom, rows grouped by milestone, dependency arrows; drag a bar to move it or drag either end to change its start or due date
  - Calendar: month grid by due date with milestones; drag a task to another day to reschedule it
- Milestones tab: progress, dates, close / reopen
- Hours (工时) tab: log time against tasks, range and member filters, daily / per-member / per-task breakdowns; members tab shows open, overdue and 30-day hours per member
- Weekly reports: one report per member per week, pre-filled with your tasks finished this week, in progress and due next week
- Project labels (in project settings) alongside global labels

**Knowledge and collaboration**

- Knowledge base: organization, department and project spaces with a document tree, Tiptap rich-text editor (images, task lists), favorites / follows / recently visited, and links between docs and tasks
- Activity stream across tasks, docs and projects
- Inbox: direct messages and notifications, with unread counts in the sidebar
- Global search over tasks, projects and docs

**Administration and integrations**

- Username/password sign-in with httpOnly cookie sessions; roles: super admin and employee
- Users (create, edit, role, department, deactivate, reset password), Excel user import with a downloadable template and dry-run preview, and a department tree
- *Task configuration*: statuses, types, priorities (order, colors, categories, safe delete with replacement), custom fields (text, number, date, select, multi-select, user; global or per project)
- API keys (per user, shown once, optional expiry, revocable) for the REST API and MCP
- MCP server at `/api/mcp` so AI agents (Cursor, Claude Code, Claude Desktop, …) can work in Vertex as a user — see [Connect AI agents (MCP)](#connect-ai-agents-mcp)
- Webhooks with HMAC-SHA256 signatures, automatic retries and a delivery log
- Attachments stored in the `uploads` volume or any S3-compatible bucket
- REST API under `/api/v1` (the same API the UI uses)

**Everywhere**

- Personal settings: profile, password, language and theme (saved to the profile)
- Light / dark / system theme; responsive layout for desktop and mobile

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
| `UPLOAD_DIR` | `./uploads` | Local attachment directory when `S3_BUCKET` is not set (`/app/uploads` in Docker) |

The Postgres role and database are named `projecty` for compatibility with existing volumes; the product itself is Vertex.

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

The dev server migrates and seeds the database on startup (see `src/instrumentation.ts`); set `SKIP_BOOTSTRAP=true` to skip that. Useful scripts:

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
  app/(app)/          authenticated pages (dashboard, tasks, projects, docs, inbox, activity,
                      search, api-keys, admin, settings)
  app/login/          sign-in page
  app/api/v1/         REST API route handlers (thin wrappers around the service layer)
  app/api/mcp/        MCP endpoint (Streamable HTTP)
  server/             auth, HTTP helpers, error types and attachment storage (local or S3)
  server/services/    service layer: all business logic, permission checks and change logging
  server/mcp/         MCP server and tool modules
  server/webhooks/    webhook queue, signing and delivery worker
  db/                 Drizzle schema, client, migrations runner and seed (incl. demo knowledge base)
  components/         shared UI (shadcn/ui primitives in components/ui)
  lib/                client helpers (API client, labels, webhook event list)
  i18n/               next-intl config; locale = user profile → cookie → Accept-Language
messages/             zh-CN.json, en.json
drizzle/              generated SQL migrations
scripts/              bootstrap, i18n check and MCP smoke test
mcp-bridge/           dependency-free stdio ↔ HTTP bridge for local-only MCP clients
```

Stack: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui, PostgreSQL + Drizzle ORM, next-intl, next-themes, Tiptap (rich text), dnd-kit (drag and drop), the official MCP TypeScript SDK.

## REST API

All endpoints live under `/api/v1` and return `{ "data": ... }` (lists may add `"meta"`), or `{ "error": { "code", "message", "details?" } }` with an HTTP status (`401 unauthorized`, `403 forbidden`, `404 not_found`, `409 conflict`, `422 validation_failed`).

Authentication: the session cookie set by `POST /api/v1/auth/login`, or `Authorization: Bearer <api key>` with a key created under **API keys** in the sidebar. A key acts as the user it belongs to, with the same permissions; changes made with a key are marked *via Agent* in the change log.

| Method & path | Description |
| --- | --- |
| `POST /auth/login`, `POST /auth/logout` | Sign in / out |
| `GET /me`, `PATCH /me`, `POST /me/password` | Current user, profile + `locale`/`theme`, change password |
| `GET /dashboard` | Counts, upcoming tasks, review queue, recent projects, activity |
| `GET /meta` | Statuses, types, priorities |
| `GET /tasks` | List. Query: `scope=assigned\|created\|reviewing\|all`, `q`, `project` (key or id), `status`, `type`, `priority` (comma-separated ids), `assignee` (id or `none`), `state=open\|closed\|all`, `due=overdue\|week\|none`, `followUp=overdue\|today\|week\|none`, `sort=updated\|created\|due\|followUp\|priority\|key`, `order`, `page`, `pageSize` |
| `POST /tasks` | Create (`projectId`, `title`, optional `description`, `statusId`, `typeId`, `priorityId`, `assigneeId`, `reviewerId` for an optional confirmer, `startDate`, `dueDate`, `waitingSince`, `nextFollowUpDate`, `nextAction`, `waitingOn`, `completionCriteria`, `estimateHours`) |
| `GET/PATCH/DELETE /tasks/{KEY-N or id}` | Read / update (any subset of fields) / soft-delete. Reads include `latestProgress` from the newest follow-up record. Entering a done/cancelled status requires `closure: { result, evidence? }` in the same create/update request. Existing closed tasks need no backfill. |
| `GET/POST /tasks/{task}/follow-ups` | List newest first / append `{ "summary", "detail", "nextAction"?, "waitingOn"?, "nextFollowUpDate"? }`; optional task fields update in the same transaction. Corrections are new records. |
| `GET /tasks/{task}/closures` | Read closure history, including result, evidence, actor and time. Evidence entries may reference a task-linked document or attachment (`{ "kind": "doc" | "attachment", "id": 7 }`) or an external HTTP(S) URL (`{ "kind": "url", "url": "https://..." }`). |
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
| `POST /tasks/{task}/move` | Board move: `{ "statusId", "orderedIds", "closure"? }` sets the status and the column order; entering done/cancelled requires a closure result |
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
| `GET/POST /docs` | List (`view=recent\|favorites\|following\|visited`, `q`, `limit`) / create (`title`, `scope=org\|department\|project`, `departmentId` or `projectId` as the scope requires, optional `parentId`, `content` as Tiptap JSON) |
| `GET /docs/tree` | Document tree (optional `projectId`) |
| `GET/PATCH/DELETE /docs/{id}` | Read (records a visit) / update (`title`, `content`, `parentId`, `sortOrder`) / delete |
| `PUT/DELETE /docs/{id}/favorite`, `PUT/DELETE /docs/{id}/follow` | Favorite / follow a doc, and undo |
| `POST /docs/{id}/attachments` | Upload an image for the editor (`multipart/form-data`, field `file`) |
| `GET /docs/{id}/tasks`, `GET/POST /tasks/{task}/docs`, `DELETE /tasks/{task}/docs/{docId}` | Doc–task links (`{ "docId": 7 }`) |
| `GET/POST /tasks/{task}/handoffs` | List / create a handoff (`toUserId`, `content`) |
| `PATCH/DELETE /handoffs/{id}` | Respond (`{ "status": "accepted\|rejected" }`) / withdraw |
| `GET/PUT /projects/{project}/weekly-reports` | Reports for a week (`week=YYYY-MM-DD`) / create or replace your own (`weekStart`, `content`; empty content deletes it) |
| `GET /projects/{project}/weekly-reports/draft` | Your tasks for pre-filling a report (`week`) |
| `GET /activity` | Activity stream (`project`, `kind=all\|task\|doc\|project`, `mine=true`, `before`, `limit`) |
| `GET/POST /messages`, `GET /messages/{userId}` | Conversations / send (`toUserId`, `body`) / one thread (marks it read) |
| `GET /notifications`, `POST /notifications/read` | List (`unread=true`, `before`, `limit`) / mark read (`{ "ids": [...] }` or `{ "all": true }`) |
| `GET /inbox/unread` | Unread message and notification counts |
| `GET /search` | Global search over tasks, projects and docs (`q`, `limit`) |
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

Vertex ships a [Model Context Protocol](https://modelcontextprotocol.io) server inside the app — nothing extra to deploy. Agents can search, create and update tasks, comment, attach files, plan milestones, log hours, read and write knowledge-base docs, hand off tasks, write weekly reports, manage projects and members, and (for administrators) manage users, departments and custom fields. There is no built-in AI assistant; you bring your own agent.

- **Endpoint:** `https://<your-host>/api/mcp` (Streamable HTTP, stateless)
- **Auth:** `Authorization: Bearer <API key>`. Create a key under **API keys** in the sidebar; it is shown only once. The page shows ready-to-paste snippets and a one-click prompt for an agent to configure and verify the connection. A newly created key is included in both; older keys cannot be displayed again.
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
| Tasks | `list_task_options`, `search_tasks` (scope, text/key, project, status, priority, type, assignee, open/closed, due window, sort, paging), `get_task`, `create_task` (incl. subtasks via `parent`), `update_task`, `move_task`, `delete_task`, `get_task_history`, `list_task_follow_ups`, `add_task_follow_up`, `list_task_closures` |
| Subtasks & dependencies | `list_subtasks`, `list_dependencies`, `add_dependency`, `remove_dependency` |
| Comments & files | `list_comments`, `add_comment`, `list_attachments`, `upload_attachment`, `download_attachment`, `delete_attachment` |
| Milestones | `list_milestones`, `get_milestone`, `create_milestone`, `update_milestone`, `delete_milestone` |
| Hours | `log_work`, `update_work_log`, `delete_work_log`, `list_task_work_logs`, `list_project_work_logs` |
| Labels | `list_labels`, `create_label`, `update_label`, `delete_label`, `get_task_labels`, `set_task_labels` |
| Custom fields | `list_custom_fields`, `get_task_custom_fields`, `set_task_custom_fields`; admin only: `create_custom_field`, `update_custom_field`, `delete_custom_field` |
| Knowledge base | `list_doc_spaces`, `list_doc_tree`, `list_docs`, `search_docs`, `get_doc`, `create_doc`, `update_doc`, `delete_doc`, `set_doc_flag` (favorite / follow), `list_task_docs`, `list_doc_tasks`, `link_task_doc`, `unlink_task_doc` |
| Handoffs | `list_handoffs`, `create_handoff`, `respond_handoff`, `withdraw_handoff` |
| Weekly reports | `list_weekly_reports`, `weekly_report_draft`, `upsert_weekly_report` |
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
- **Knowledge base**: organization and department docs are readable by everyone; project docs only by project members. Anyone can edit organization docs, department docs are editable by members of that department, and project docs by non-viewer members of an active project. Authors can always edit their own organization and department docs.

## Status

All four planned phases have shipped: the core task loop (phase 1), project planning views (phase 2), knowledge and collaboration (phase 3), and integrations and operations (phase 4).
