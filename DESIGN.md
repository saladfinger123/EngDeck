# Design System — EngDeck

<!-- impeccable:design-schema 1 -->

## World

**Macro-Calibrated Precision Workbench** (Operate). Pure achromatic neutral surfaces with a calibrated Surface 0–2 ramp and Palette A (Engineering Blue + Agent Teal). Light and dark are equal first-class scenes with zero decorative glows, radial washes, or background grids. Status, priority, and type colors live strictly inside bordered `.specimen-plate` chips.

## Color

Achromatic neutral surface hierarchy paired with semantic Engineering Blue (human/workspace primary) and Signal Teal (AI Agent / MCP activity).

| Token | Light | Dark | Role |
|---|---|---|---|
| `--background` | `#F7F7F7` (Surface 0) | `#0E0E0E` (Surface 0) | App canvas |
| `--sidebar` | `#F7F7F7` (Surface 0) | `#0E0E0E` (Surface 0) | Shell rail |
| `--card` | `#FFFFFF` (Surface 1) | `#141414` (Surface 1) | Main surface, cards, auth panel |
| `--popover` | `#FFFFFF` (Surface 1) | `#1A1A1A` (Surface 2) | Menus & floating surfaces |
| `--secondary` / `--muted` | `#F2F2F2` (Surface 2) | `#1A1A1A` (Surface 2) | Recessed controls & containers |
| `--foreground` | `#111111` | `#F2F2F2` | Body text |
| `--primary` | `#1D4ED8` (Engineering Blue) | `#3B82F6` (Engineering Blue) | Primary actions & active nav icon |
| `--agent` | `#0D9488` (Agent Teal) | `#2DD4BF` (Agent Teal) | Agent / MCP attribution (`via Agent` badge, MCP icon) |
| `--course` | `#1D4ED8` | `#3B82F6` | Active course / selection |
| `--sidebar-hover` | `rgba(17, 17, 17, 0.045)` | `rgba(255, 255, 255, 0.055)` | Neutral hover state for inactive sidebar items |
| `--border` | `rgba(17, 17, 17, 0.09)` | `rgba(255, 255, 255, 0.08)` | Hairline borders |
| `--specimen-*` / `.specimen-plate` | bordered plates (`@utility specimen-plate` in `src/app/globals.css`) | bordered plates | Status / priority / type color quarantine |
| Semantic | `--destructive` / `--warning` / `--success` | same jobs | State only |

## Typography

- **UI / headings:** Google Sans (`--font-google-sans` via `next/font/google`).
- **Data / keys:** Source Code Pro (`--font-source-code-pro`) for `KEY-N`, digests, monospace data.
- **CJK fallbacks:** `PingFang SC`, `Hiragino Sans GB`, `Microsoft YaHei`, `Noto Sans SC`, `Noto Sans CJK SC`, `sans-serif`.
- Scale ratio ~1.125–1.2; fixed rem steps (Operate). Tabular nums on counts and dates (`.tabular`).

## Layout & density

- Sidebar + top bar shell (`src/components/app-shell.tsx`). Main workspace (`bg-card` Surface 1) separates cleanly from the sidebar (`bg-sidebar` Surface 0); main content `max-w-7xl` with generous section gaps and tight intra-group spacing.
- Primary sidebar (`w-60` / `240px` expanded, `w-[56px]` collapsed rail, auto-collapses on `/docs/*` unless manually expanded; `Ctrl+\` / `⌘+\` toggle) aligns its `h-14` brand divider with `TopBar`; nav items use neutral `hover:bg-sidebar-hover` for inactive items and bordered tint `bg-sidebar-accent text-sidebar-accent-foreground ring-1 ring-inset ring-primary/20` for active items (no gradient ribbons or one-sided accent bars), with `.vx-scroll-shadows` edge affordances.
- **Centered Antigravity login stage (`src/app/login/page.tsx`, `login-stage.tsx`, `antigravity-field.tsx`):** Single-brand centered stage (`#FFFFFF` light / `#0E0E0E` dark) framed by a 3-layer OKLCH EngDeck orbital particle field with a real-DOM exclusion mask (`excludeRefs`) protecting header, hero/card, and footer; clean top bar (`Logo`, compact `LocaleSwitcher`, `ThemeToggle`); centered hero + calibrated Surface 1 `LoginForm` card (`max-w-[396px]`, `#FFFFFF` / `#161618`) with high-contrast monochrome ink CTA (`#111111` light / `#F2F2F2` dark); and bottom feature strip + `&copy; EngDeck` + labeled motion toggle pill.
- Mobile: sidebar → sheet; denser padding; same token vocabulary.

## Components

- shadcn/ui primitives restyled via CSS variables.
- **Specimen plate:** small bordered color chip via the `.specimen-plate` utility in `src/app/globals.css` alongside `--specimen-*` tokens for status/priority/type (color never as left-border callouts).
- **Project badge (`<ProjectBadge />`):** Tinted plates (`xs`/`sm`/`md` with 14% accent fill, 34% border, accent icon/monogram) in navigation, docs tree, and task pickers; solid accent plates (`lg`/`xl`) on project cards and detail headers. Supports 20 curated Lucide engineering icons with automatic uppercase `key` monogram fallback.
- **Agent attribution:** `border border-agent/25 bg-agent/10 text-agent` distinguishes AI Agent actions and MCP setup chrome from primary blue human actions.
- Buttons, inputs, tabs share one radius (`--radius`) and focus ring vocabulary.
- Empty: teach next action. Loading: skeletons with stagger. Error: problem + recovery.

## Motion

| Moment | Behavior |
|---|---|
| Tokens | `--vx-ease-arrive` (`cubic-bezier(0.16, 1, 0.3, 1)`), `--vx-ease-depart` (`cubic-bezier(0.4, 0, 1, 1)`), `--vx-duration-feedback` (`150ms`), `--vx-duration-enter` (`220ms`), `--vx-duration-overlay` (`200ms`), `--vx-duration-exit` (`150ms`), `--vx-duration-exit-fast` (`120ms`), `--vx-duration-theme` (`200ms`) |
| Page enter | `.vx-enter` fade+rise `220ms` `--vx-ease-arrive` |
| List stagger | `.vx-stagger > *` `200ms` item enter, `24ms` step, capped at item 7 (`144ms`) |
| ViewTransitions | Anchored shell (`vx-sidebar`, `vx-topbar`), `.vx-vt-fade` content/Suspense swap |
| Overlays | Asymmetric timing: enter `160ms`/`200ms` `--vx-ease-arrive`, exit `120ms` (popovers/menus/selects/tooltips) or `150ms` (dialogs/sheets) `--vx-ease-depart` |
| Disclosures | `.vx-details` smooth `block-size`/`opacity` expand via `interpolate-size: allow-keywords` where supported |
| Drag & drop | `.vx-drag-overlay` lift + `180ms` `--vx-ease-arrive` `dropAnimation` (disabled on reduced motion) |
| Theme crossfade | Scoped `document.startViewTransition` root crossfade (`html[data-vx-theme-transition]`, `200ms`) |

Respect `prefers-reduced-motion` (including disabling `::view-transition-*` animations).

## Brand assets

Official **Stacked Deck** SVG Mark: `LogoMark` (`src/components/logo-mark.tsx`) renders an inline `28x28` SVG (`rx="6"`) composed of three stacked bars in `var(--primary)` with a Signal Teal Agent node (`var(--agent)`) on the middle row. Static theme-variant SVG and raster icon assets (`public/icon.svg`, `public/engdeck-icon-light.svg`, `public/engdeck-icon-dark.svg`, `public/icon-32.png`, `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`, `public/favicon.ico`) live in `public/`. Product name always **EngDeck**. Stdio MCP bridge lives at `mcp-bridge/engdeck-mcp.mjs` (with `vertex-mcp.mjs` shim); Webhook requests emit `X-EngDeck-*` headers (with `X-Vertex-*` transition headers).

## Anti-references

Cyan-violet ambient glows, gradient ribbons, or decorative background grids; generic purple-on-white SaaS templates; metric-card dashboard clutter; card-for-everything layouts.
