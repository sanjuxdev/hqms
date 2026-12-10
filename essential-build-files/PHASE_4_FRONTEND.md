# Phase 4: Frontend (Kiosk, Doctor Console, Public Display)

**Goal:** three usable pages, no build step. Polling first; live updates arrive in Phase 5.
**Prerequisite:** GATE 3 passed. **Sprint 3.**

## Pages (`app/static/`)

### `kiosk.html` (reception, NFR-05)
- Three large buttons: Emergency, Urgent, Routine.
- Click calls `POST /api/patients`, then shows the ticket code in large type for 5 seconds.
- Shows an error banner if the API fails.

### `console.html` (doctor)
- Doctor dropdown (from `/api/doctors`).
- Buttons: **Call next**, **Start**, **Complete**, **No-show**, enabled only when valid for the current entry.
- Shows the current patient ticket and the number waiting.
- Handles `QUEUE_EMPTY` and `DOCTOR_BUSY` with friendly messages.

### `display.html` (waiting room, FR-11)
- Big "Now serving" list: each doctor's current ticket.
- "Next up": first 10 waiting tickets in priority order.
- Refresh with `setInterval(fetchSnapshot, 2000)` for now.
- Tickets only; never show anything beyond the code.

### `js/common.js`
```js
async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await res.json();
  if (!res.ok) throw body.error || { code: "UNKNOWN", message: "Request failed" };
  return body;
}
```
Use `textContent`, not `innerHTML`, for any server-provided text.

## Tests

Automated (`tests/integration/test_static.py`):
- `/kiosk.html`, `/console.html`, `/display.html` return 200 and contain expected element ids (`id="btn-emergency"`, `id="call-next"`, `id="now-serving"`).

Manual UAT script (record results in `docs/UAT.md`, date and tester name):

| # | Steps | Expected |
|---|---|---|
| U1 | Kiosk: press Routine, Urgent, Emergency | Codes R-001, U-001, E-001 |
| U2 | Display | Next up shows E-001, U-001, R-001 |
| U3 | Console as Doctor 1: Call next | E-001 now serving; display updates within 2 s |
| U4 | Doctor 1: Call next again | Message "finish current patient first" |
| U5 | Start then Complete | Console resets; E-001 gone from display |
| U6 | Doctor 2: Call next then No-show | U-001 marked no-show, removed |
| U7 | Call next with empty queue | Friendly "no patients waiting" |
| U8 | Stop server, press kiosk button | Error banner, no crash |
| U9 | Use a phone-width window | Pages remain usable |

## GATE 4

- [ ] Gates 0-3 tests pass
- [ ] Static tests pass
- [ ] UAT U1-U9 all pass, signed in `docs/UAT.md`
- [ ] No server text injected with `innerHTML` (`grep -rn innerHTML app/static` returns nothing unsafe)
- [ ] Screenshots of all three pages saved to `docs/img/`
- [ ] `git tag phase-4-pass`

## Portfolio evidence
UI screenshots, UAT table for the quality checklist, sprint 3 mid-point notes.
