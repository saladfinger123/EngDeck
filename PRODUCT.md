# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are engineering team members and super admins inside a self-hosted organization: planning work, tracking tasks (`KEY-N`), handling confirmation and follow-up handoffs, documenting knowledge, and coordinating with AI agents via MCP. They switch between Chinese (zh-CN) and English UI while the product name stays **EngDeck**.

## Product Purpose

EngDeck is a self-hostable engineering project delivery, knowledge base, and MCP workspace so a team can plan projects, track tasks with confirmers and follow-ups, keep field-by-field history, maintain linked wiki docs, and let AI agents operate the same API with full audit attribution. Success means the daily operate loop (dashboard → tasks → project views → docs → inbox) feels clear, fast, and trustworthy on light and dark, desktop and mobile.

## Positioning

One English-branded **EngDeck** with the **Stacked Deck** SVG mark (Engineering Blue bars + Agent Teal node), shipping PM + wiki + audited native MCP in one self-hosted product — built on a Macro-calibrated neutral surface ramp and Palette A rather than a generic SaaS dashboard skin.

## Operating Context

Authenticated app shell with sidebar + top bar. Core workflows: streamlined sign-in; dashboard queues; tasks list/detail; project list/board/timeline/calendar plus milestones, hours, members, settings; linked knowledge base tree + editor; inbox; activity feed (with distinct `via Agent` badges); admin (users, departments, task config, webhooks); personal settings; API keys & MCP setup. REST under `/api/v1`; MCP at `/api/mcp` (plus stdio bridge `mcp-bridge/engdeck-mcp.mjs` (plus `mcp-bridge/vertex-mcp.mjs` compat shim) configured via `ENGDECK_URL` / `ENGDECK_API_KEY`). Light / dark / system theme. i18n: zh-CN and en for UI chrome; brand name always **EngDeck**.

## Capabilities and Constraints

- Preserve all existing features and routes; do not break APIs, auth cookies (`pj_session`), API key prefixes (`pj_`), or Webhook headers (`X-EngDeck-*`, with legacy `X-Vertex-*` transition headers).
- Keep zh-CN / en i18n keys working (`pnpm check:i18n` must pass).
- Official Stacked Deck SVG mark (`src/components/logo-mark.tsx`) and static light/dark/PNG/ICO assets in `public/`.
- Stack is the existing Next.js + TypeScript + Tailwind + shadcn/ui app.
- Streamlined login copy & layout, pure neutral Surface 0–2 ramp, Palette A (Engineering Blue + Agent Teal), Google Sans + Source Code Pro typography.
- Cards only when they aid interaction; reduce clutter; intentional motion (page enter, list stagger, board card lift, theme crossfade).

## Brand Commitments

- Product name: **EngDeck** (English only; never translated in UI).
- Official **Stacked Deck** SVG mark (Engineering Blue `#1D4ED8`/`#3B82F6` + Agent Teal `#0D9488`/`#2DD4BF`), adapting automatically to light and dark themes.
- Typography: Google Sans (`--font-google-sans`) + Source Code Pro (`--font-source-code-pro`) with CJK fallbacks; Macro-calibrated neutral surfaces without ambient glow clutter; light + dark first-class; desktop + mobile.

## Evidence on Hand

- README product description and MCP bridge documentation.
- Icon set: `public/icon.svg`, `public/engdeck-icon-light.svg`, `public/engdeck-icon-dark.svg`, PNG/ICO variants.
- `src/app/globals.css`, `src/app/layout.tsx`, `src/components/logo-mark.tsx`, `src/components/app-shell.tsx`, `src/app/login/page.tsx`.

## Product Principles

1. Task clarity over decoration — operators must scan queues and act without hunting.
2. Human vs. agent legibility — Engineering Blue owns primary human controls; Signal Teal marks audited Agent / MCP activity.
3. One vocabulary across every surface — pure neutral Surface 0–2 hierarchy, shared controls, and consistent density rhythm.
4. Bilingual UI, monolingual brand — i18n for chrome, EngDeck for identity.
5. Self-hosted trust — light/dark, empty/loading/error, and responsive behavior are first-class.

## Accessibility & Inclusion

Keyboard-reachable controls, visible focus, and contrast suitable for long work sessions in both themes. Support zh-CN CJK fallbacks alongside Google Sans and Source Code Pro.
