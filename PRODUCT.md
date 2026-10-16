# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are employees and super admins inside a self-hosted team: planning work, tracking tasks (`KEY-N`), reviewing, documenting knowledge, and coordinating via inbox/activity. They switch between Chinese (zh-CN) and English UI while the product name stays **Vertex**.

## Product Purpose

Vertex is a self-hostable project management + knowledge base + MCP surface so a team can plan projects, track tasks with reviewers and due dates, keep field-by-field history, write wiki docs, and let AI agents operate the same API. Success means the daily operate loop (dashboard → tasks → project views → docs → inbox) feels clear, fast, and trustworthy on light and dark, desktop and mobile.

## Positioning

One English-branded Vertex with an official folded-ribbon **V** mark (violet→cyan on a squircle), shipping PM + wiki + MCP in one self-hosted product — not a generic SaaS dashboard skin.

## Operating Context

Authenticated app shell with sidebar + top bar. Core workflows: sign-in; dashboard queues; tasks list/detail; project list/board/timeline/calendar plus milestones, hours, members, settings; knowledge base tree + editor; inbox; activity; admin (users, departments, task config, webhooks); personal settings; API keys. REST under `/api/v1`; MCP at `/api/mcp`. Light / dark / system theme. i18n: zh-CN and en for UI chrome; brand name always Vertex.

## Capabilities and Constraints

- Preserve all existing features and routes; do not break APIs or data models.
- Keep zh-CN / en i18n keys working (`check:i18n` must pass).
- Official icon assets already in `public/` (light/dark adaptive); do not invent a new mark.
- Stack is the existing Next.js + TypeScript + Tailwind + shadcn/ui app (not greenfield stack choice).
- Full UI redesign is in scope: login, shell, dashboard, tasks, project views, wiki, inbox, activity, admin, empty/loading/error states.
- Cards only when they aid interaction; reduce clutter; intentional motion (page enter, list stagger, board card lift, theme crossfade).

## Brand Commitments

- Product name: **Vertex** (English only; never translated in UI).
- Official folded-ribbon **V** icon (violet→cyan), light and dark variants already in repo; theme must swap mark and tokens together.
- User frontend taste (binding): distinct craft (not generic AI purple-on-white unless DESIGN.md deliberately owns a ribbon-tied cyan↔violet); expressive purposeful fonts (not Inter/Roboto/Arial/system stacks); atmosphere via gradients/subtle texture; light + dark first-class; desktop + mobile.

## Evidence on Hand

- README product description and phase 1–4 feature list.
- Icon set: `public/vertex-icon-light.svg`, `public/vertex-icon-dark.svg`, PNG/ICO variants.
- Incumbent UI implementation under `src/` (anti-reference for redesign; product truth preserved).

## Product Principles

1. Task clarity over decoration — operators must scan queues and act without hunting.
2. Brand lives in precise details (mark, tokens, type, motion), not loud chrome.
3. One vocabulary across every surface — same controls, states, and density rhythm.
4. Bilingual UI, monolingual brand — i18n for chrome, Vertex for identity.
5. Self-hosted trust — light/dark, empty/loading/error, and responsive behavior are first-class.

## Accessibility & Inclusion

Keyboard-reachable controls, visible focus, and contrast suitable for long work sessions in both themes. Support zh-CN CJK fallbacks alongside chosen Latin faces.

<!--
Init note: No structured question tool was available in this harness. PRODUCT.md was authored from the explicit redesign brief + repository evidence. Inferred-from-brief facts are the Users situation detail and Product Principles wording; brand, platform, capabilities, and icon commitments are user-stated.
-->
