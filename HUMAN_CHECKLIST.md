# Human Checklist

Items requiring manual verification. Complete these before claiming an unconditional release.

## Phase 0
- [ ] Start the app from the repository root with `uvicorn app.main:app --reload`; open `http://127.0.0.1:8000/docs` in a browser and confirm Swagger loads.
- [ ] Create a GitHub Projects board with columns Backlog, Sprint, In Progress, Testing, Done; add one issue per Phase 0-7 task and save start/end board screenshots.

## Phase 3
- [ ] Perform the Swagger register/call/start/complete pass and save screenshots.

## Phase 4
- [ ] Complete and sign the browser portions of U1-U9 in `docs/UAT.md` (especially U8/U9 and two-window update timing); capture kiosk, console, and display screenshots.

## Phase 5
- [ ] Run `uvicorn app.main:app --reload`, open `/display.html` in two separate browser windows, register/call/start/complete a synthetic ticket, and verify both displays update over SSE; open `/dashboard.html` and verify mean/p90 wait bars, hourly arrivals/completions, throughput/no-show KPIs, and the demo-data button after `HQMS_DEV=1` is set. Save the dashboard screenshot.

## Phase 6
- [x] Run the load test: `PYTHONPATH=. /tmp/hqms-venv/bin/python scripts/load_test.py` and verify combined p95 under 300ms. (Recorded in `docs/LOAD_RESULTS.md`: combined p50=2.45 ms, p95=160.12 ms.)

## Phase 7
- [ ] Perform a fresh-clone run using only README instructions.
- [ ] Rehearse the demo once end-to-end without edits (follow `docs/DEMO.md`).
- [ ] Verify and sign all facts/references in the portfolio, especially the failure case study; preserve `[VERIFY]` markers until confirmed.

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
- [ ] 11_failure_case_study.md — verify Therac-25 references
- [ ] 12_final_reflection.md — confirm all numbers match PROGRESS.md
