# Changelog

All notable changes to **EngDeck** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
