<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Browser Support Policy
- **Target Baseline**: Support **Baseline Widely available** features natively without fallbacks, plus **Baseline Newly available** features when paired with progressive enhancement or lightweight (< 25 LOC, zero external dependency) fallbacks.
- **Radix / Overlay Policy**: Retain Radix UI primitives for complex top-layer menus/selects/popovers until CSS Anchor Positioning, `focusgroup`, and `closedby` reach cross-engine Baseline, while adopting native `overscroll-behavior: contain`, `scrollbar-color`, `content-visibility: auto`, and `:user-invalid` immediately.
- **Origin Trials & Volatile APIs**: Keep `.mwgrc` (`allowOriginTrials` / `allowVolatileFeatures`) disabled unless explicitly opted in for Chromium-targeted experiments (e.g., WebMCP).
