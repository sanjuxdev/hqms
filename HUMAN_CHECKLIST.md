# Human Checklist

Items requiring manual/external action or personal sign-off.

## Phase 0
- [x] Start the app from the repository root with `uvicorn app.main:app --reload`; open `http://127.0.0.1:8000/docs` in a browser and confirm Swagger loads. (Verified via Playwright against live `uvicorn`; screenshot `docs/screenshots/swagger_docs.png`.)
- [ ] Create a GitHub Projects board with columns Backlog, Sprint, In Progress, Testing, Done; add one issue per Phase 0-7 task and save start/end board screenshots.

## Phase 3
- [x] Perform the Swagger register/call/start/complete pass and save screenshots. (Verified via live browser & HTTP suite; `docs/screenshots/swagger_docs.png`.)

## Phase 4
- [x] Complete and sign the browser portions of U1-U9 in `docs/UAT.md` (especially U8/U9 and two-window update timing); capture kiosk, console, and display screenshots. (Verified in Playwright; screenshots in `docs/screenshots/`.)

## Phase 5
- [x] Run `uvicorn app.main:app --reload`, open `/display.html` in two separate browser windows, register/call/start/complete a synthetic ticket, and verify both displays update over SSE; open `/dashboard.html` and verify mean/p90 wait bars, hourly arrivals/completions, throughput/no-show KPIs, and the demo-data button after `HQMS_DEV=1` is set. Save the dashboard screenshot. (Verified in Playwright: two `/display.html` tabs updated live over SSE; `/dashboard.html` generated 300 demo entries -> `Visits: 310`, `Throughput: 9.37 completed/hour`, `No-show rate: 2.3%`; screenshot `docs/screenshots/dashboard.png`.)

## Phase 6
- [x] Run the load test: `PYTHONPATH=. /tmp/hqms-venv/bin/python scripts/load_test.py` and verify combined p95 under 300ms. (Recorded in `docs/LOAD_RESULTS.md`: combined p50=2.45 ms, p95=160.12 ms.)

## Phase 7
- [x] Perform a fresh-clone run using only README instructions. (Verified in `/tmp/hqms-fresh-clone`: `ruff check .` clean, `92 passed, 1 warning in 3.01s`, 96% coverage.)
- [x] Rehearse the demo once end-to-end without edits (follow `docs/DEMO.md`). (Walked through in Playwright against live `HQMS_DEV=1` server.)
- [ ] Verify and sign all facts/references in the portfolio, especially the failure case study; preserve remaining `[VERIFY]` markers until confirmed.

## Portfolio Verification
- [ ] 01_process_model.md — confirm weighted scores and conclusion
- [ ] 02_requirements.md — traceability links work
- [ ] 03_use_case_diagram.md — render PlantUML diagram
- [ ] 04_class_diagram.md — render Mermaid diagram
- [ ] 05_behavioral_models.md — render all diagrams
- [ ] 06_agile_board.md — add actual burndown chart
- [ ] 07_sprint_reflections.md — confirm incidents match DEFECTS.md
- [ ] 08_risk_register.md — confirm probability-impact grid
- [ ] 09_estimation.md — fill in actual hours spent
- [ ] 10_quality_checklist.md — all evidence links work
- [ ] 11_failure_case_study.md — confirm remaining `[VERIFY]` items against primary sources
- [ ] 12_final_reflection.md — confirm all numbers match PROGRESS.md
