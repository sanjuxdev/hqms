# 04 · Components

Source: `frontend/src/design/primitives/` and `frontend/src/design/components.css`.

## Primitives

| Primitive | Notes |
|---|---|
| `Button` | Variants: primary (ink pill), secondary, outline, ghost, danger; sizes sm/lg/icon; loading/disabled |
| `Card` / `CardHeader` / `CardBody` | White editorial surface, blank/soft description, optional action slot |
| `Badge` / `TriageBadge` / `StatusBadge` | Triage badge always renders level letter + text label, never colour alone |
| `DataTable` | Column config + row renderer; accessible caption; empty state |
| `Field` / `TextInput` / `Select` / `Switch` | Labelled controls with hint/error wiring (`aria-describedby`, `aria-invalid`) |
| `Feedback` (`Banner`, `EmptyState`, `ErrorState`, `Skeleton`) | Inline status, empty guidance, retryable errors, loading placeholders |
| `Overlay` (`Modal`, `ConfirmDialog`, `Drawer`) | Labelled dialogs, Escape close, focus management; backdrop |
| `Tabs` | `role="tablist"` navigation with active state |
| `Toast` / `ToastProvider` / `useToast` | Live-region announcements, tone-coded |
| `StatCard` | KPI value + label + hint + icon |
| `ProfileAvatar` | Local staff/doctor avatar image or initials fallback |
| `ConnectionStatus` | Live/offline indicator used by polling screens |

## Editorial patterns

- `.vita-*` classes style public/landing/login/display: serif display titles,
  charcoal bands, peach pills, hairline rules, collage/spotlight cards.
- `.vita-page` / `.vita-main` / `.vita-footer-shell` frame public pages.
- `.clinic-*` classes frame the Live 3D canvas, legend, room strip and camera
  controls.
- `.gallery-anatomy` displays local anatomical line-art studies in `/design`.

## Non-negotiable UI contracts

1. Dynamic text uses `textContent`/React text nodes only; never `innerHTML`.
2. Kiosk and display pages remain dependency-free HTML in `app/static/`.
3. Console "Call next" and other mutations use a single-flight guard while a
   request is in flight.
4. Triage is conveyed by letter + label + colour, never colour alone.
5. Public display/kiosk never render patient names, phone numbers or IDs.
6. The browser holds only the HttpOnly session cookie + readable CSRF token;
   no Supabase key is ever bundled.
