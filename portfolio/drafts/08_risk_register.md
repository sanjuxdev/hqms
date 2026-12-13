# 8. Risk Register

| ID | Risk | Prob (1-5) | Impact (1-5) | Score | Mitigation | Contingency | Status |
|---|---|---|---|---|---|---|---|
| R1 | Double-called patient (race condition) | 3 | 5 | 15 | Atomic conditional UPDATE + concurrency test (NFR-02) | Manual cancel + re-register | MITIGATED (Phase 6) |
| R2 | Real patient data used in demo | 2 | 5 | 10 | Synthetic data only; no PII columns; NFR-03 test | Delete DB, regenerate | MITIGATED |
| R3 | Low-priority patients starve | 3 | 4 | 12 | Aging rule (FR-14) — ROUTINE → URGENT after 60 min | Manual priority bump | MITIGATED (Phase 6) |
| R4 | Team member unavailable | 3 | 3 | 9 | Pair on core service; small tasks | Re-split backlog | OPEN (solo project) |
| R5 | Scope creep (auth, SMS) | 4 | 3 | 12 | Explicit out-of-scope list; Could items droppable | Cut FR-14 | MITIGATED |
| R6 | SQLite write contention | 2 | 3 | 6 | WAL mode + busy_timeout; short transactions | Switch to PostgreSQL via HQMS_DB_URL | MITIGATED (Phase 6) |
| R7 | Display shows stale data after server hiccup | 3 | 3 | 9 | SSE with polling fallback | Manual refresh instruction | MITIGATED (Phase 5) |
| R8 | Timezone/clock bugs in wait times | 3 | 4 | 12 | UTC everywhere; injected clock; time-travel tests | Recompute from event log | MITIGATED (Phase 2) |
| R9 | AI-generated code contains defects | 4 | 3 | 12 | Tests first; review each file; phase gates | Revert to last tag | OPEN (continuous) |
| R10 | Deadline slip | 3 | 4 | 12 | Phase gates expose delay early; Could items droppable | Cut FR-14 | MITIGATED |

## Status Summary

| Status | Count |
|---|---|
| MITIGATED | 7 |
| OPEN | 3 |

## Probability-Impact Grid

```
         Impact
         1    2    3    4    5
Prob 1   .    .    .    .    .
     2   .    .    .    .   R2
     3   .    .   R4   R3   R1
     4   .    .   R5,R9 R10  .
     5   .    .    .    .    .
```

High-score risks (≥12) received active mitigation. R4, R9, R10 remain open but monitored.
