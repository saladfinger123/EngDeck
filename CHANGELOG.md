# Changelog

All notable changes to **EngDeck** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
