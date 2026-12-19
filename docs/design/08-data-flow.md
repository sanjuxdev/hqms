# 08 · Data flow & privacy boundary

```mermaid
flowchart LR
  subgraph Browser[Browser]
    UI[React SPA / Vite build]
    Store[TanStack Query cache]
    Cookie[HttpOnly session cookie + CSRF token]
    Html[Kiosk / display static HTML]
  end

  subgraph Server[FastAPI]
    API[Routers /api/*]
    Guards[Auth + RBAC + CSRF dependencies]
    Svc[Services: QueueService, Analytics, Auth, Settings, Simulation]
    Repo[Repositories]
    Domain[app/domain.py pure state machine + priority]
  end

  DB[(SQLite / PostgreSQL)]
  SSE[/api/stream SSE/]

  UI --> Store
  Store -->|fetch JSON| API
  UI --> Cookie
  Cookie --> Guards
  Html -->|fetch /api/patients, /api/queue/snapshot| API
  API --> Guards --> Svc
  Svc --> Domain
  Svc --> Repo --> DB
  API --> SSE --> UI
  API --> SSE --> Html
```

## Read/refresh paths

- Dashboard, queue, console, live 3D and doctors poll React Query queries
  (queue/doctors every 5s, stats summary every 20s).
- `useQueueStream` subscribes to `/api/stream` SSE snapshots to prompt refresh.
- Display board and static kiosk/display poll `/api/queue/snapshot` every 3–5s
  and subscribe to `/api/stream` when `EventSource` is available.
- The public snapshot contains only `now_serving` (doctor label + ticket code)
  and `next` (up to 10 ticket codes).

## Mutation paths

- `POST /api/patients` (staff session or kiosk key) creates an anonymous ticket
  and optional `auto_route` emergency room assignment.
- Queue transitions (`call-next`, `start`, `complete`, `no-show`, `cancel`,
  priority override) go through `QueueService`, never direct ORM writes.
- All timestamps are naive UTC and serialized with a trailing `Z` in responses.

## Privacy rules

- `patients` stores only an opaque UUID + triage level + created_at; no names,
  phone numbers or national IDs exist in the schema.
- `queue_entries.patient_gender` is a synthetic avatar label used only for
  decorative Live 3D characters.
- Queue events and auth events are append-only.
- Browser never receives Supabase keys; auth is server-mediated with HttpOnly
  cookies and CSRF double-submit for mutations.
