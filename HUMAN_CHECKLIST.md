# Human checklist

Items requiring access or interaction not available in this run. Complete these before claiming an unconditional release.

## Phase 0
- [ ] Start the app from the repository root with `uvicorn app.main:app --reload`; open `http://127.0.0.1:8000/docs` in a browser and confirm Swagger loads.
- [ ] Create a GitHub Projects board with columns Backlog, Sprint, In Progress, Testing, Done; add one issue per Phase 0-7 task and save start/end board screenshots.

## Phases 3-7
- [ ] Phase 6 load gate: from the repository root run `PYTHONPATH=. /tmp/hqms-venv/bin/python scripts/load_test.py`; record the actual output in `docs/LOAD_RESULTS.md` and verify combined p95 is under 300 ms. The automated run was denied in this environment, so this result has not been measured.
- [ ] Phase 3: perform the Swagger register/call/start/complete pass and save screenshots.
- [ ] Phase 4: complete and sign the browser portions of U1-U9 in `docs/UAT.md` (especially U8/U9 and two-window update timing); capture kiosk, console, and display screenshots.
- [ ] Phase 5: run `uvicorn app.main:app --reload`, open `/display.html` in two separate browser windows, register/call/start/complete a synthetic ticket, and verify both displays update over SSE; open `/dashboard.html` and verify mean/p90 wait bars, hourly arrivals/completions, throughput/no-show KPIs, and the demo-data button after `HQMS_DEV=1` is set. Save the dashboard screenshot.
- [ ] Phase 7: perform a fresh-clone run using only README instructions; repeat/sign final UAT; rehearse the demo once end-to-end without edits.
- [ ] Verify and sign all facts/references in the portfolio, especially the failure case study; preserve `[VERIFY]` markers until confirmed.
