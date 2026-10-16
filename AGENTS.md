<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Browser Support Policy
- **Target Baseline**: Support **Baseline Widely available** features natively without fallbacks, plus **Baseline Newly available** features when paired with progressive enhancement or lightweight (< 25 LOC, zero external dependency) fallbacks.
- **Radix / Overlay Policy**: Retain Radix UI primitives for complex top-layer menus/selects/popovers until CSS Anchor Positioning, `focusgroup`, and `closedby` reach cross-engine Baseline, while adopting native `overscroll-behavior: contain`, `scrollbar-color`, `content-visibility: auto`, and `:user-invalid` immediately.
- **Origin Trials & Volatile APIs**: Keep `.mwgrc` (`allowOriginTrials` / `allowVolatileFeatures`) disabled unless explicitly opted in for Chromium-targeted experiments (e.g., WebMCP).

## Project Context (EngDeck)

### 1. Product & Stack
- **Product**: **EngDeck** (monolingual English brand across `zh-CN` and `en` UI; formerly `Vertex` / `Trail` / `Projecty`). Self-hosted engineering project delivery, knowledge base, and native MCP (`/api/mcp`) workspace.
- **Stack**: Next.js 16 (App Router, standalone Docker output), React 19, TypeScript, Tailwind CSS v4, shadcn/ui + Radix, Drizzle ORM + PostgreSQL 16, TipTap, `exceljs`, `@modelcontextprotocol/sdk`.
- **Repository**: `https://github.com/saladfinger123/EngDeck` (public, default branch `main`).

### 2. Compatibility & Safety Guardrails
- **Keep backward compatibility** for auth cookie `pj_session`, existing `pj_` API key prefix, `mcp-bridge/vertex-mcp.mjs` shim (forwards to `mcp-bridge/engdeck-mcp.mjs`), `VERTEX_*` env fallbacks, and dual webhook headers (`X-EngDeck-*` primary + `X-Vertex-*` transition).
- **API Key Scopes**: `api_keys` supports `access_mode` (`read_only` | `standard` | `full`) and `allowed_project_ids`; one-click Agent prompt auto-issues `standard` keys.

### 3. Visual Identity & Verification Baseline
- **Design**: Macro-calibrated neutral surfaces (`#F7F7F7`/`#FFFFFF`/`#F2F2F2` light; `#0E0E0E`/`#141414`/`#1A1A1A` dark), Palette A (Engineering Blue `#1D4ED8`/`#3B82F6` for human actions + Signal Teal `#0D9488`/`#2DD4BF` `--agent` for Agent/MCP), `Google Sans` + `Source Code Pro`, inline Stacked Deck SVG mark (`src/components/logo-mark.tsx`). Full spec in `DESIGN.md`.
- **Checks**: Run `node scripts/check-i18n.mjs`, `node --experimental-strip-types --test tests/*.test.ts`, `pnpm lint`, and TypeScript/Next build checks before committing.
- **Asset & Hygiene Rules**: Keep `messages/zh-CN.json` and `messages/en.json` keys identical, keep `DESIGN.md`, `/guide`, `src/server/mcp/server.ts` (`INSTRUCTIONS`), and `skills/engdeck/` in sync with behavior changes, and never commit real credentials, internal host details, or proprietary project identifiers.
