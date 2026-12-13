# 9. Project Estimation

## Story Points (Bottom-Up)

| Phase | Description | Points |
|---|---|---|
| 0 | Scaffold + health check | 3 |
| 1 | Data layer (models, repository) | 5 |
| 2 | Queue service + domain rules | 13 |
| 3 | REST API | 8 |
| 4 | Frontend (kiosk, console, display) | 8 |
| 5 | Live analytics + SSE | 13 |
| 6 | Hardening (concurrency, load test) | 8 |
| 7 | Release + documentation | 5 |
| **Total** | | **63** |

Planned velocity: ~16 points per one-week sprint → 4 sprints.

**Actual velocity:** 63 points over 4 sprints = 15.75 points/sprint (matches plan).

---

## Basic COCOMO (Organic Mode)

Effort = 2.4 × (KLOC)^1.05 person-months

Measured KLOC (app + tests):
- `app/`: ~600 LOC
- `tests/`: ~400 LOC
- Total: ~1.0 KLOC

Effort = 2.4 × 1.0^1.05 = **2.4 person-months** (≈ 480 hours for one person).

**Actual effort:** [VERIFY] — fill in your actual hours.

**Why COCOMO overestimates for student projects:**
- Assumes industry overhead (meetings, maintenance, documentation bureaucracy).
- Student projects are greenfield, solo, and time-boxed.
- No production support, on-call, or legacy integration.

---

## Function Points (Optional)

| Category | Count |
|---|---|
| External inputs (register, call-next, start, complete, no-show, cancel) | 6 |
| External outputs (snapshot, stats, events, stream) | 4 |
| External inquiries (list doctors, health check) | 2 |
| Internal logical files (patients, doctors, queue_entries, queue_events) | 4 |
| External interfaces | 0 |

Rough FP estimate: ~25 FP. At ~4 hours/FP (agile), that's ~100 hours of development.

---

## Lessons Learned

- Story-point estimates were accurate because each phase was well-scoped.
- The biggest unknown was SQLite write contention under TestClient; load testing early (Sprint 4) caught it.
- COCOMO is not useful for small, solo, greenfield projects — it's calibrated for large teams with maintenance overhead.
