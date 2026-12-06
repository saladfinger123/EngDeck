# Changelog

All notable changes to **EngDeck** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.5.1] - 2026-12-06

### Added
- **Project task table (`src/app/(app)/projects/[key]/column-widths.ts`, `project-task-table.tsx`)**: Added a **Maximize title width** action in the Column Widths popover that measures the unclipped header and cell width of every visible non-title column and assigns all remaining container width to the title column (raising the title column width cap from `960px` to `2400px` for wide monitors).
- **Inline latest progress editing (`src/app/(app)/tasks/[key]/task-detail.tsx`, `src/server/services/tasks.ts`, `src/server/mcp/tools/tasks.ts`)**: Turned the **Latest progress** block inside the task Execution Plan card into an editable auto-saving textarea (`latestProgressSummary`, max 500 chars), synchronized `latestProgressAt` on set/clear without mutating historical follow-up entries, exposed `latestProgressSummary` on `PATCH /api/v1/tasks/[task]` and MCP `update_task`, and added localized activity-log field labels.

## [0.5.0] - 2026-12-03

Apply Drizzle migrations `0010` through `0013` before serving this release. `0010` enables the `pg_trgm` extension and must run as a role that can create extensions.

### Added
- **Search and task metadata (`drizzle/0010_tier1_ai_discipline_search.sql`)**: Added `pg_trgm` search, task `discipline`, `idempotencyKey`, and `sourceRef`, Markdown table conversion, optimistic `expectedUpdatedAt` conflict checks, project-context budgeting, and throttled API key `lastUsedAt` updates.
- **Workflow inbox (`drizzle/0011_tier2_excel_proposals_views_kb.sql`)**: Added the AI proposal queue (`submit_proposal_batch` with `$tempId` and `dryRun`), saved views, external parties with SLA chase lists, Excel `KEY-N` upsert with `[CF:<key>]` custom-field round-trip, and knowledge-base trash, Markdown export, and org templates.
- **Comment collaboration (`drizzle/0012_comments_reply_reactions.sql`)**: Added two-level threaded replies, @mentions, task links, emoji reactions, and an inline TipTap composer for comments and messages.
- **MCP toolsets and workflow gates (`drizzle/0013_tier3_mcp_workflows_notifications.sql`)**: Added `?toolsets=` / `X-EngDeck-Toolsets` filtering, 5 native prompts, 3 read-only resources, weekly rollup, review gates, WBS templates, recurring tasks, dependency-risk warnings, WeCom Markdown / Feishu card / generic JSON webhook adapters, notification preferences, and a mobile quick-action bar.
- **In-app guide**: Rebuilt `/guide` into 7 scenario chapters and synced `skills/engdeck` to v1.7.0.

### Changed
- **Top bar and inbox**: Replaced the command-palette search dialog with an inline top-bar field, fixed notification popover overflow, and added server-side inbox filters, unread pagination, and read receipts.
- **New task dialog**: Stopped long project names from covering the status column, and pinned the dialog header and footer while the form scrolls.

## [0.4.4] - 2026-12-02

### Fixed
- **Drizzle migration snapshot continuity (`drizzle/meta/0009_snapshot.json`)**: Added the missing Drizzle v7 snapshot for `0009_ocr_audit_fixes.sql` (`attachments_doc_id_docs_id_fk`, `handoffs_task_round_uq`, `handoffs_task_pending_uq`) so `drizzle-kit generate` stays in sync with `src/db/schema.ts`.
- **Test fixture sanitization (`tests/m1-auth-csrf.test.ts`)**: Replaced personal domain examples in CSRF/cookie unit tests with `engdeck.example.com`.

## [0.4.3] - 2026-12-01

### Security
- **API key scope tightening**: Prevented project-scoped `full` keys from inheriting `isAdmin` or invoking `adminOnly` MCP tools, blocked project creation and `/api/v1/webhooks` / `/api/v1/config/custom-fields` endpoints across scoped and non-full keys, blocked project `archive`/`restore` on `standard` keys, and denied `/api/v1/me` profile/password mutations with API keys.
- **Auth & SSRF hardening**: Isolated `"unknown"` IP login-rate-limit failures to per-username buckets, expanded `url-guard` private IPv6 coverage (`::ffff:0:0:0/96`, `fec0::/10`, `100::/64`), and removed `verbatim: true` DNS pinning constraints while passing multi-address resolution lists.
- **MCP transport & stdio bridge**: Added streaming body-size enforcement (`MCP_MAX_BODY_BYTES`) and error-safe `server.close()` handling on `/api/mcp`, plus `text/event-stream` (`data:`) extraction in `mcp-bridge/engdeck-mcp.mjs`.

### Fixed
- **Database constraints (`drizzle/0009_ocr_audit_fixes.sql`)**: Added cascade foreign key `attachments_doc_id_docs_id_fk` on `attachments.doc_id` and uniqueness indexes `handoffs_task_round_uq` and `handoffs_task_pending_uq`; removed duplicate stub docs insert in `seedDemo`.
- **Transactions & locking**: Wrapped task dependency cycle checks, handoff respond/withdraw transitions, weekly report upserts, custom field value updates, doc move/restore/init-skeleton, task parent-hierarchy checks, and `deleteTask` soft-deletes in row-locked `db.transaction` blocks; added `pg_try_advisory_xact_lock` coordination on hourly digest ticks.
- **Cross-project isolation & input validation**: Filtered cross-project doc references (`task-docs`, `doc-lint`, `docs.loadDoc`), scoped `task-config` global mutations, added Zod v4-safe `createSubtaskInput` (avoiding `.omit()` runtime errors on refined `createTaskInput`), enforced 32-bit signed integer ceilings (`intParam`, MCP `ref`), calendar date validation, TipTap nesting depth bounds (`MAX_TIPTAP_DEPTH = 64`), and email/password validation on user import (`messages/en.json`, `messages/zh-CN.json`).

### Added
- **Regression tests (`tests/ocr-audit-fixes.test.ts`)**: Added unit coverage for project-scoped `full` / `standard` key boundaries, `"unknown"` IP rate-limit isolation, extended IPv6 SSRF ranges, `intParam` bounds, TipTap sanitization, MCP Zod schemas, and stdio bridge SSE framing.

## [0.4.2] - 2026-11-29

### Added
- **CI**: GitHub Actions workflow runs i18n, lint, typecheck, unit tests, and production build on pushes and pull requests to `main`.
- **Targeted security tests**: Permission, API-key scope, archived-project, upload-limit, revision-snapshot, database error-mapping, and MCP bridge coverage in `tests/`.

### Changed
- **Auth and sessions**: Trusted-proxy client IP handling, a per-username login bucket, cookie-request CSRF checks, secure cookies on HTTPS, and fail-closed API key access modes. Admin password reset revokes API keys; self-service password change does not.
- **API key scope**: Project-scoped keys cannot use direct messages, non-project document writes, or unfiltered notifications, and read-only keys do not mark threads read.
- **Documents**: Org pages stay wiki-editable, while delete and move are limited to the author or an admin and checked across descendants. Concurrent appends and updates lock the row, and revision numbers are unique.
- **Archived projects**: Content edits, including custom field changes on an archived project, are rejected for every role.
- **Uploads and imports**: Multipart requests are size-checked before they are buffered. Excel import emits one batch webhook and aggregated notifications.
- **MCP**: Database failures return HTTP 500, Postgres unique and foreign-key errors map to conflict and bad request, `move_task` reorders in one transaction, and the stdio bridge times out and replies only for requests that have an id.
- **Defense in depth**: Webhook URL checks cover more embedded private addresses, search wildcards are escaped, `/api/v1/meta` requires an actor, webhook secrets are masked after creation or rotation, and a Permissions-Policy header is set.

### Security
- Seed and compose defaults no longer ship a fixed demo password. New databases require an explicit Postgres password and do not seed demo data unless asked.

## [0.4.1] - 2026-11-28

### Changed
- **One-Click MCP + Skill Onboarding (`messages/*.json`, `src/app/(app)/api-keys/api-keys-manager.tsx`, `/guide`)**: Expanded the one-click Agent connection prompt into a three-step onboarding flow (MCP config -> non-blocking `engdeck` Skill install/update via `npx -y skills add` or raw public repo fallback -> read-only `whoami`/`list_projects` verification), added a compact Skill CLI copy row on `/api-keys`, updated `/guide`, and added `tests/agent-prompt.test.ts`.
- **Public Repository Sanitization (`AGENTS.md`, `README.md`, `skills/engdeck/`, `tests/`)**: Removed private deployment infrastructure metadata and replaced internal project/client/user examples with generic placeholders across docs, UI placeholders, MCP tool descriptions, Skill playbooks, and tests; updated `README.md` for public self-hosting and `v1.4.0` Skill parity.

## [0.4.0] - 2026-11-28

### Added
- **Engineering Disciplines & Department Doc Spaces (`drizzle/0006_disciplines_and_dept_spaces.sql`)**: Added configurable `disciplines` catalog (`code`, localized `name`/`nameEn`, active toggle, reorder, deletion guard) and `departments.hasDocSpace` toggle across `/admin/departments`, REST APIs (`/api/v1/disciplines`, `/api/v1/departments/reorder`), and MCP (`list_disciplines`, updated `create_department` / `update_department`).
- **One-Click User Invite & Deactivated User Deletion**: Added one-click invite/reset message copy (`src/lib/user-invite.ts`), deletion impact preview (`GET /api/v1/users/[id]/delete-impact`), permanent deletion of deactivated users (`DELETE /api/v1/users/[id]`, `src/lib/user-delete.ts`), and MCP `delete_user` (`adminOnly`, `destructive`).
- **Customizable Project Icon Badges (`drizzle/0007_project_icon.sql`)**: Added `projects.icon` (`src/lib/project-appearance.ts`, `src/components/project-badge.tsx`) with 20 curated Lucide icons, 12-color palette auto-selection, sidebar quick-edit popover, and MCP `create_project` / `update_project` `icon` support.
- **Unit Tests**: Added `tests/departments-disciplines.test.ts`, `tests/nav-state.test.ts`, `tests/project-appearance.test.ts`, `tests/user-delete.test.ts`, and `tests/user-invite.test.ts`.

### Changed
- **Knowledge Base Consistency & Lint Polish**: Aligned KB project spaces to active projects and archived projects with existing docs, enforced archived-project write protection, added bilingual (`zh-CN`/`en`) AI lint prompt output, refined `orphan_doc` detection, hardened same-space `parentId` move and recursive `aiPolicy` subtree delete guards, and polished `expectedUpdatedAt` / explicit-save UX.
- **Navigation & Sidebar Alignment**: Aligned `h-14` sidebar brand divider with top bar, added neutral `--sidebar-hover` and bordered active states, persistent sidebar collapse (`Ctrl+\` / `Cmd+\`, auto-collapse on `/docs/*`), and `.vx-scroll-shadows` edge affordances (`src/lib/nav-state.ts`, `src/components/app-shell.tsx`).
- **Antigravity Login Stage Hardening (`src/app/login/antigravity-field.tsx`, `login-stage.tsx`, `login-form.tsx`)**: Upgraded to a 3-layer OKLCH EngDeck orbital particle field with real-DOM exclusion mask (`excludeRefs`), WCAG >= 3:1 monochrome CTA contrast (`#111111` light / `#F2F2F2` dark), and accessibility/reduced-motion improvements (`DESIGN.md`).
- **EngDeck Agent Skill (`skills/engdeck/` v1.4.0)**: Merged `v1.3.0` task evidence email-subject rules with verified `v0.4.0` admin/discipline/KB/project-icon capabilities and synced the exact 87-tool MCP inventory (`SKILL.md`, `references/mcp-and-api-playbook.md`).

## [0.3.0] - 2026-11-28

### Added
- **Engineering Knowledge Base (`drizzle/0004_engineering_kb.sql`)**: Added 8 document-control fields (`docNo`, `docType`, `discipline`, `revision`, `docStatus`, `supersededByDocId`, `sourceParty`, `effectiveDate`, `pinnedForAi`, `aiPolicy`), discipline spaces, engineering KB templates, immutable revision history & restore, file attachments, bidirectional GFM table Markdown <-> TipTap conversion, and project context / task-distill endpoints & MCP tools.
- **Master / Subtask 3-Level WBS Hierarchy**: Added hierarchical `parentId` task links (up to 3 levels) across backend validation, REST routes, 16-column Excel export/import (`Parent` round-trip), MCP (`create_task` / `update_task` / `search_tasks` / `list_subtasks` / `delete_task` subtask strategies), List/Board/Timeline/Calendar views, and task detail management.
- **LLM Wiki Workflow (`drizzle/0005_doc_links.sql`)**:
  - Automatic internal `/docs/<id>` link extraction and `doc_links` backlink index (with `scripts/backfill-doc-links.ts`), surfaced on document detail pages and via REST/MCP `get_doc` (`backlinks`).
  - Zero-token deterministic KB health check (`GET /api/v1/docs/lint` and MCP `lint_project_docs`) covering 6 rules (`pinned_overflow`, `duplicate_doc_no`, `superseded_ref`, `stale_draft`, `missing_meta`, `orphan_doc`), plus an interactive Health Check & Custom AI Lint dialog (`src/components/docs/doc-lint-dialog.tsx`).
  - Extended `init_project_doc_skeleton` and templates with `Wiki index` (`wiki_index`), read-only `KB lint rules (Schema)` (`lint_schema`), and append-only `KB maintenance & lint log` (`wiki_log`).
  - Upgraded `DistillTaskDocDialog` with searchable append-to-existing-topic-doc compilation (`mode: "append"`).
- **In-App User Guide (`/guide`)**: Added bilingual, jargon-free scenario guide with sidebar navigation, in-page keyword search, category tabs, sticky TOC, and deep links (covering Active Baselines vs AI-Pinned Background, Health Check & Custom AI Lint, Backlinks, and WBS).
- **Antigravity Login Stage (`src/app/login/login-stage.tsx`, `antigravity-field.tsx`)**: Added centered login layout with interactive capsule field and reduced-motion support.

### Changed
- **Explicit-Confirm Document Saving**: Removed background `sessionStorage` draft auto-save and blocking recovery modals (`src/lib/doc-draft.ts`), adding explicit 3-option in-app leave confirmation (`src/lib/doc-leave-guard.ts`) and `expectedUpdatedAt` conflict checks.
- **Knowledge Base Panel Layout**: Added resizable and collapsible left document tree and right page TOC panels.
- **Dashboard Queue Layout**: Prevented `waitingOn` pill truncation and clipping on the home dashboard follow-up queue.
- **EngDeck Agent Skill (`skills/engdeck/` v1.2.0)**: Updated `SKILL.md` and `references/mcp-and-api-playbook.md` with WBS hierarchy authoring rules, LLM Wiki 3-loop guidance, `lint_project_docs`, `backlinks`, and explicit baseline protection rules.

## [0.2.0] - 2026-11-27

### Added
- **Agent Skill (`skills/engdeck/` v1.0.0)**: Added cross-agent skill and reference playbooks covering EngDeck's core task/follow-up model, daily queue workflows, external stakeholder tracking, Excel export/import, Webhook verification, and MCP/REST governance.
- **Follow-up & Waiting Filters**: Added `followUp=due` and `waiting=true|false` query filtering in `listTasksQuery` / `buildListTasksWhere` and in the task filter bar.
- **Isomorphic Markdown Parser (`src/lib/markdown.ts`)**: Extracted pure-JS `markdownToTiptap` and `sanitizeLinkHref` helpers shared between server services and client follow-up rendering.
- **Unit Tests (`tests/phase0-fixes.test.ts`)**: Added coverage for role avatar `initials`, `markdownToTiptap`, and `sanitizeLinkHref`.

### Changed
- **Motion & ViewTransition Choreography**: Synced ViewTransition crossfades, theme transition handling, progress bar easing, and UI primitive transitions across `button`, `dropdown-menu`, `popover`, `select`, `sheet`, `tooltip`, `loading`, and project/docs views.
- **Dashboard Deep-Links & Unified Filter Bar**: Wired Dashboard "Follow-up Queue" and "Waiting on External" links directly to filtered `/tasks` views; merged overlapping status/state selects into one control and clarified the due-date placeholder.
- **Follow-ups Markdown Rendering**: Rendered task follow-up details via `RichTextView` + `markdownToTiptap` instead of raw text.
- **Top-Bar New Task Deduplication**: Kept a single `+ New Task` trigger in the top bar (auto-preselecting the active project on `/projects/<KEY>`) and removed duplicate page-header triggers.
- **API Keys Table**: Collapsed revoked/expired API keys by default behind an interactive toggle.

### Fixed
- Eliminated horizontal overflow and tab bar vertical micro-scrollbars in project overview, tasks page, and `TabsList` (`min-w-0`, `overflow-y-hidden`).
- Localized missing activity log actions (`follow_up_added`, `closure_recorded`, `password_reset`) and task fields (`waitingOn`, `waitingSince`, `nextFollowUpDate`, `nextAction`, `completionCriteria`), with proper date formatting.
- Fixed CJK avatar `initials` clipping for `管理员` (`管理` instead of `理员`).
- Prevented 404 navigation from stale inbox notifications pointing to soft-deleted tasks or docs (`targetDeleted` badge and non-navigating row).

## [0.1.0] - 2026-11-27

### Added
- EngDeck brand identity, Stacked Deck SVG mark, Macro-calibrated neutral surfaces, and dual-header webhooks (`X-EngDeck-*` + `X-Vertex-*` transition headers).
- Follow-up queues, `.xlsx` task export/import with preflight validation, bulk task editing, and scoped API keys (`read_only` / `standard` / `full` + project whitelists).
- Native Streamable HTTP `/api/mcp` endpoint and `mcp-bridge/engdeck-mcp.mjs` stdio bridge.
