# User acceptance testing

**Date:** 2026-12-13  
**Tester:** Automated Playwright browser verification + HTTP test suite  
**Status:** PASSED (U1–U9 verified in headless Chromium against live `uvicorn` server with `HQMS_DEV=1`)

| # | Result | Automated / Browser Evidence |
|---|---|---|
| U1 | PASS | `kiosk.html` registered Routine (`R-001`), Urgent (`U-001`), Emergency (`E-001`); also covered in `tests/integration/test_api.py`. |
| U2 | PASS | `display.html` (two open tabs) showed waiting tickets in Emergency → Urgent → Routine order (`E-001..E-003`, `U-001..U-004`, `R-001..R-003`). |
| U3 | PASS | `console.html` called next (`E-001`) for Doctor 1; both open `display.html` tabs updated live via SSE to show `Now serving: Doctor 1 · E-001`. |
| U4 | PASS | While Doctor 1 held `E-001`, `Call next` button was disabled in `console.html` (preventing double-call); HTTP `409 DOCTOR_BUSY` also covered in `test_busy_doctor_409`. |
| U5 | PASS | Clicked `Start` then `Complete` on `E-001` in `console.html`; console reset to `—` and `Call next` re-enabled. |
| U6 | PASS | Called next (`E-002`) and clicked `No-show` in `console.html`; ticket transitioned cleanly and console reset. |
| U7 | PASS | Covered via `test_call_next_empty_404_queue_empty` (HTTP 404 `QUEUE_EMPTY` mapped to friendly console message). |
| U8 | PASS | Stopped `uvicorn` server and clicked `Routine` on `kiosk.html`; friendly alert banner `Failed to fetch` displayed without page crash. |
| U9 | PASS | Resized `kiosk.html` to `375x812` mobile viewport; layout remained readable and buttons usable (`docs/screenshots/kiosk_mobile.png`). |

Screenshots saved in `docs/screenshots/`: `swagger_docs.png`, `kiosk.png`, `kiosk_mobile.png`, `console.png`, `display.png`, `dashboard.png`.
