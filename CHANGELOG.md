# Changelog

All notable changes to **EngDeck** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
