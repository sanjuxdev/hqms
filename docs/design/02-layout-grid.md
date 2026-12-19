# 02 · Layout & grid

## App shell (staff SPA)

```text
┌─────────────────────────────────────────────────────────────────────┐
│ sidebar (248px, sticky)      │ topbar (64px): title + profile menu   │
│ ‑ brand wordmark             ├───────────────────────────────────────┤
│ ‑ Operations / Insights /    │ page (max 1480px, 24px column gap)    │
│   Administration nav groups  │ header: eyebrow, serif title, actions │
│ ‑ active item: ink pill      │ KPI grid · cards · tables · forms     │
│ ‑ footer brand               │                                       │
└─────────────────────────────────────────────────────────────────────┘
```

- `--sidebar-width: 248px`; `--topbar-height: 64px`.
- Main page width is capped at `1480px` and centred.
- Below tablet width the sidebar becomes an off-canvas drawer with a backdrop
  and a topbar menu button (`aria-expanded`, `aria-controls="sidebar"`).
- `.kpi-grid` lays out 4 KPI cards on desktop, 2 on narrow screens.
- `.grid-2` and `.grid-3` provide responsive card columns.

## Editorial column grid

- Horizontal rules and the ambient 25% hairline vertical grid echo print
  layout columns.
- Public landing sections use generous vertical rhythm
  (`clamp(56px, 8vw, 104px)`) and hairline dividers.
- Hero uses a 2-column split: serif headline + actions left, visual/illustration
  right; collapses to one column at `700px`.

## Responsive breakpoints

| Breakpoint | Changes |
|---|---|
| `≤ 1024px` | Sidebar collapses to drawer; login layout compresses |
| `≤ 960px` | Public hero columns tighten |
| `≤ 700px` | Public hero/journey/story become single column; assurances stack |
| `≤ 720px` | Live 3D stage height drops to 340px |
| `≤ 600px` | Public navigation links hide; compact wordmark and CTA |
| `≤ 560px` | KPI cards become 2 columns; page actions stretch |

## Display and kiosk

- `/display` (React route) and `/static/display.html` use large ticket typography
  on a charcoal panel with an "Up next" list on paper.
- `/static/kiosk.html` is a dependency-free large-target triage chooser.
- Both public display surfaces show anonymous ticket codes only.
