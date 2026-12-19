# 05 · Priority selection & emergency routing

Implementation: `app/domain.py` (`effective_level`, `pick_next`) and
`app/services/queue_service.py` (`register`, `_auto_route_emergency`,
`_auto_route_waiting_emergency`, `call_next`, `complete`, `no_show`,
`override_priority`).

## Priority selection (`pick_next`)

For waiting entries, `effective_level = max(1, triage_level - floor(waited_minutes / aging_minutes))`
when `aging_minutes > 0` (capped at Emergency; `0` disables aging).

Sort key, ascending:

1. Effective triage level (lower = more urgent).
2. `aged_into_emergency` flag: a genuinely triaged Emergency (`triage_level == 1`)
   sorts ahead of a non-emergency aged up to level 1.
3. `arrived_at` (FIFO).
4. Entry `id` (deterministic tie-break).

The frontend renders the server-returned `/api/queue` order directly; it does
not re-sort by raw triage level, so aging promotions are preserved.

```mermaid
flowchart TD
  A[Waiting entries] --> B{aging_minutes > 0?}
  B -- no --> C[effective = triage_level]
  B -- yes --> D[promotions = floor waited / aging_minutes]
  D --> E[effective = max 1, triage_level - promotions]
  C --> F[sort key effective, aged_into_emergency, arrived_at, id]
  E --> F
  F --> G[First entry = next to call]
```

## `POST /api/patients` with `auto_route: true` and triage EMERGENCY

```mermaid
flowchart TD
  R[Register emergency entry] --> P[Find most recent preceding entry]
  P --> Q{Predecessor has active on-duty doctor?}
  Q -- yes --> X{Occupant in room?}
  X -- yes --> Y[Release occupant to WAITING<br/>append PREEMPTED event with detail preempted by E-xxx]
  X -- no --> Z[Claim room for emergency]
  Y --> Z
  Z --> ZC{Claim succeeded?}
  ZC -- yes --> C1[Append CALLED event<br/>detail inherited from ticket] --> DONE[CALLED in inherited room]
  ZC -- no --> F
  Q -- no/unassigned/inactive --> F[Find first free active doctor]
  F --> FC{Free room found?}
  FC -- yes --> C2[Append CALLED event<br/>detail fallback reason] --> DONE2[CALLED in free room]
  FC -- no --> S[Scan CALLED entries of active doctors<br/>excluding genuine emergencies]
  S --> SC{Preemptable CALLED entry?}
  SC -- yes --> PR[Pick least urgent / latest called<br/>release to WAITING + PREEMPTED event<br/>claim room for emergency] --> DONE3[CALLED in preempted room]
  SC -- no --> W[Leave emergency WAITING<br/>first in priority order]
```

Note: the initial predecessor inheritance path may preempt an occupant that is
`CALLED` or `IN_SERVICE` so the emergency enters the inherited room immediately;
the fallback preemption path selects only `CALLED` entries.

## Freeing a room later

When `complete` or `no_show` frees an on-duty doctor's room,
`_auto_route_waiting_emergency` claims the oldest waiting genuine Emergency
(`triage_level == 1`) into that room and writes a `CALLED` event with detail
`auto-routed emergency`. Overriding a waiting entry to Emergency via
`PATCH /api/queue/{id}/priority` also runs `_auto_route_emergency`. Regular
`call_next` selects waiting emergency tickets first through `pick_next`.

## Client opt-in

- SPA `frontend/src/api/client.ts` `registerPatient` always includes
  `auto_route: true`; non-emergency levels ignore it server-side.
- Kiosk `app/static/kiosk.html` sends `auto_route: true`.
- Existing register-then-`call_next` callers passing no flag keep default
  `false` behaviour (auto-routing opt-in).
