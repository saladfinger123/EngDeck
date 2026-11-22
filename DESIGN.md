# Design System — Vertex

<!-- impeccable:design-schema 1 -->

## World

**Mineral Specimen Cabinet** (Operate). Cool vitreous grounds; status color lives only inside bordered specimen plates; a cyan→violet ribbon marks the active course. Seed `dd18adc3`, grounded index 4. Light and dark are equal first-class scenes (daylight cabinet / evening matte case).

## Color

Restrained strategy with a committed shell tint.

| Token | Light | Dark | Role |
|---|---|---|---|
| `--background` | cool mist cyan-slate | matte mineral near-black | Canvas |
| `--foreground` | deep slate-ink | soft mineral white | Body |
| `--primary` | ribbon cyan | brighter cyan | Primary actions |
| `--course` / violet | ribbon violet | luminous violet | Active course only |
| `--sidebar` | misted cyan-violet tint | deeper matte with cyan wash | Shell rail |
| `--specimen-*` / `.specimen-plate` | bordered plates (`@utility specimen-plate` in `src/app/globals.css`) | bordered plates | Status / priority / type color quarantine |
| Semantic | destructive / warning / success | same jobs | State only |

Atmosphere: soft radial cyan↔violet washes + hairline grid texture on shell and login — never flat single-color voids. Do not use purple as the default primary CTA on white; cyan owns actions, violet owns selection.

## Typography

- **UI / headings:** Sora (purposeful geometric; not Inter/Geist/system).
- **Data / keys:** Source Code Pro for `KEY-N`, digests, monospace data.
- **CJK fallbacks:** PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC.
- Scale ratio ~1.125–1.2; fixed rem steps (Operate). Tabular nums on counts and dates.

## Layout & density

- Sidebar + top bar shell (platform standard). Main content `max-w-7xl` with generous section gaps, tight within groups.
- Cards only when they contain interaction or a coherent work unit; dashboard queue links are flat interactive rows/tiles without nested card chrome.
- Mobile: sidebar → sheet; denser padding; same token vocabulary.

## Components

- shadcn/ui primitives restyled via CSS variables.
- **Specimen plate:** small bordered color chip via the `.specimen-plate` utility in `src/app/globals.css` alongside `--specimen-*` tokens for status/priority/type (color never as left-border callouts).
- **Ribbon course:** 2px cyan→violet gradient edge on active nav / selected column.
- Buttons, inputs, tabs share one radius (`--radius`) and focus ring vocabulary.
- Empty: teach next action. Loading: skeletons with stagger. Error: problem + recovery.

## Motion

| Moment | Behavior |
|---|---|
| Page enter | `.vx-enter` fade+rise ~220ms ease-out |
| List stagger | `.vx-stagger > *` delayed opacity/transform |
| Board card lift | hover/drag: translateY + soft shadow |
| Theme crossfade | `color`/`background-color`/`border-color` ~200ms on `html` |

Respect `prefers-reduced-motion`.

## Brand assets

Official ribbon-V mark: `LogoMark` (`src/components/logo-mark.tsx`) renders `/icon-192.png`, while theme-variant SVG/PNG and favicon icon assets (`vertex-icon-light.svg`/`.png`, `vertex-icon-dark.svg`/`.png`, `vertex-favicon-v2.ico`, `icon-32.png`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`) live in `public/`. Product name always **Vertex**.

## Anti-references

Incumbent Geist + generic purple-primary shadcn skin; metric-card dashboard templates; purple-on-white SaaS cliché; flat single-color voids; card-for-everything layouts.
