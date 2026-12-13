# 12. Final Reflection

## What Was Built vs. Planned

| Planned (REQUIREMENTS.md) | Built | Notes |
|---|---|---|
| FR-01 Register patient with triage | ✅ | Kiosk + API |
| FR-02 Unique daily ticket codes | ✅ | E-001, U-001, R-001 etc. |
| FR-03 Priority order | ✅ | Emergency > Urgent > Routine; FIFO within |
| FR-04 Call next | ✅ | Atomic claim + retry |
| FR-05 No double-call | ✅ | Concurrency test 50 parallel |
| FR-06 Start/complete | ✅ | Full lifecycle |
| FR-07 No-show | ✅ | Manual + grace timeout |
| FR-08 Cancel | ✅ | Reception only |
| FR-09 Valid transitions only | ✅ | Pure state machine |
| FR-10 Append-only events | ✅ | Immutable audit log |
| FR-11 Live display | ✅ | SSE + polling fallback |
| FR-12 Analytics | ✅ | Mean/p90, throughput, no-show rate |
| FR-13 Grace timeout | ✅ | Background expiry worker |
| FR-14 Anti-starvation aging | ✅ | ROUTINE → URGENT after 60 min |
| FR-15 Synthetic data | ✅ | Seeded generator for demos |

All Must requirements implemented. All Should and Could items implemented.

---

## Key Technical Decisions and Whether They Held Up

| Decision | Held Up? | Notes |
|---|---|---|
| Pure `domain.py` | ✅ | Made priority and state tests trivial |
| Atomic conditional UPDATE | ✅ | No double-calls under 50 parallel threads |
| Append-only events | ✅ | Enabled analytics and replay |
| Injected clock | ✅ | Deterministic time-travel tests |
| SQLite first | ✅ | WAL + busy_timeout fixed contention for demo scale |
| SSE for display | ✅ | Live updates within 1 second |
| Layered monolith | ✅ | Clean separation; no ORM in routers |

---

## Three Real Numbers

| Metric | Value |
|---|---|
| Velocity | 63 story points over 4 sprints = 15.75 points/sprint |
| Test count / coverage | 92 tests; 96% combined coverage (domain 100%, services 95%) |
| Load test p95 | 160 ms combined (gate: <300 ms) |

---

## What Failed and What I Learned

| Failure | Lesson |
|---|---|
| Initial pytest collection failure | Always verify the venv exposes the repo root |
| Concurrency test first run: 15/20 claims | Retry ceiling too low; raised to 100 |
| Load test p95 = 23 s with 50 workers | TestClient GIL + SQLite WAL; reduce workers or document limitation |
| Clock called directly in service | Inject clock always; write tests that assert on timestamps |

The biggest surprise was how badly SQLite under TestClient behaves with 50 concurrent writers — not a code bug, but an architectural constraint of the chosen stack.

---

## How the Process Model Worked in Practice

Scrum with V-model gates was effective:
- Sprint boundaries provided rhythm.
- Phase gates forced discipline: no phase marked done until all tests pass.
- The hybrid prevented "it works on my machine" by requiring automated evidence.

**What I would change:** Add explicit pair-review sessions if working in a team. For solo work, the gates were sufficient.

---

## Ethics

- **Health data:** No real patient data stored; synthetic only. Tickets are anonymised.
- **Triage fairness:** Priority rule is transparent (FR-03); aging rule prevents starvation (FR-14).
- **AI assistance:** Code was generated with AI help; all code was reviewed and tested. No AI-written test was accepted without understanding it.
- **Honest disclosure:** Known limitations are documented in README. No feature is claimed that does not exist.

---

## What I Would Do Next

| Priority | Enhancement |
|---|---|
| 1 | Authentication (OAuth2/JWT) — currently anyone can call next |
| 2 | PostgreSQL for production write concurrency |
| 3 | SMS/WhatsApp notifications for called patients |
| 4 | Multi-department queues |
| 5 | Admin UI for doctor management |

---

## Personal Skill Growth

- **Testing discipline:** Learned to write tests before or alongside code; to inject time; to test concurrency explicitly.
- **Architecture:** Understood why layering matters; saw the benefit of pure domain code.
- **Process:** Experienced how sprint gates expose integration problems early.
- **Documentation:** Practiced writing specs, diagrams, and traceability matrices.

---

## Conclusion

HQMS met all its Must requirements, passed all phase gates, and produced a working demo. The codebase is 96% covered, lint-clean, and documented. The main remaining work is human verification (browser UAT, screenshots, portfolio fact-checking) — all tracked in `HUMAN_CHECKLIST.md`.

The project demonstrated that a disciplined, test-driven, layered approach produces reliable software even when built with AI assistance.
