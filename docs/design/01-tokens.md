# 01 · Design tokens

Source of truth: `frontend/src/design/tokens.css` and `frontend/src/design/themes.css`.

## Palette — light editorial `admin` theme

| Token | Value | Use |
|---|---|---|
| `--bg` | `#f8f5f0` | Warm off-white page canvas |
| `--surface` / `--surface-solid` | `#ffffff` | Cards, panels, controls |
| `--surface-2` | `#f3efe8` | Quiet nested surfaces |
| `--surface-3` / `--surface-hover` | `#eae3d8` / `#efeae1` | Hover and inset states |
| `--border` / `--border-strong` | `#e5ded3` / `#d3c9ba` | Hairline editorial rules |
| `--text` | `#18181b` | Ink — headings, body emphasis, primary buttons |
| `--text-muted` | `#5a5751` | Supporting copy |
| `--text-faint` | `#8a847a` | Metadata, captions |
| `--accent` / `--primary` | `#18181b` | Ink accent; no decorative colour competing with triage |
| `--accent-peach` | `#ffd6c2` | Peach wash / CTA surfaces |
| `--accent-soft` | `#fde8dc` | Soft peach chip fill |
| `--accent-border` | `#f5c6af` | Peach outline |
| `--primary-contrast` | `#ffffff` | Text on ink |
| Inverted band | `#1c1c1e` in public/story cards | Black feature bands |
| Mint wash | `rgb(215 242 214 / …)` | Ambient gradient wash |
| Pale-yellow wash | `rgb(251 244 180 / …)` | Ambient gradient wash |

The page background composes a 25% hairline vertical grid over soft radial
washes of pale yellow, mint and peach on `#f8f5f0`.

### Reserved triage palette

Triage colour is never used for generic UI accents. Every triage badge also
carries a letter and text label (never colour-only).

| Level | Token | Value | Meaning |
|---|---|---|---|
| 1 | `--triage-emergency` | `#ef4444` | Emergency — always first |
| 2 | `--triage-urgent` | `#f59e0b` | Urgent |
| 3 | `--triage-routine` | `#22c55e` | Routine — FIFO + aging |

## Typography

| Role | Family | Notes |
|---|---|---|
| Display serif | **Instrument Serif** (400) | Self-hosted via `@fontsource/instrument-serif` (OFL); display headings, hero, editorial card titles |
| UI sans | **Inter Variable** | Body, labels, controls |
| Data mono | **JetBrains Mono Variable** | Ticket codes, timestamps, clocks |

Sizes range from `--text-2xs` (11px) to `--text-display` (clamp 2.75–5rem).
Serif display headings use `font-weight: 400` with tight negative tracking.

## Shape, elevation & motion

- Radii: `--radius-xs: 4px`, `sm: 8px`, `md: 12px`, `lg: 18px`, `xl: 26px`, `pill: 999px`.
- Cards use `16px` radius and a restrained long soft shadow; buttons are pills
  (black filled primary, outline secondary/ghost).
- Motion durations: `120ms` fast, `200ms` base, `320ms` slow with ease-out.
- `prefers-reduced-motion: reduce` collapses motion tokens and transitions.

## Focus & accessibility

- Focus ring: `0 0 0 2px #f8f5f0, 0 0 0 4px #18181b`.
- Minimum interactive target height: 38–44px; sidebar items 44px.
- Contrast targets: ink `#18181b` and muted `#5a5751` on off-white/white.
