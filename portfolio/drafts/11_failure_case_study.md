# 11. Software Failure Case Study: Therac-25

## Summary

> `[VERIFY]` All Therac-25 historical facts, dates, locations, and casualty counts below are unverified draft summaries and must be confirmed against primary sources (Leveson & Turner 1993; FDA 1987) before final submission.

The Therac-25 radiation therapy machine (1985–1987) `[VERIFY]` delivered at least six massive
radiation overdoses, causing severe injuries and three deaths `[VERIFY]`. It remains one of
the most cited software-related failures in safety-critical systems.

---

## Timeline

| Date | Event |
|---|---|
| 1985 | First overdose reported; AECL (manufacturer) denied software cause. |
| June 1985 | Patient in Ontario receives overdose; AECL blames "unknown cause." |
| July 1985 | Second overdose; AECL claims "impossible" without hardware fault. |
| 1986 | Third overdose in Texas; hardware interlocks removed by design. |
| 1987 | Fourth and fifth overdoses; FDA issues recall. |
| 1987 | Nancy Leveson and Clark Turner publish root-cause analysis. |

---

## Technical Root Causes

1. **Race condition:** The software reused a shared variable (`data-entry` flag) across
   concurrent tasks. If the operator typed quickly, the system could enter an
   invalid mode where the high-power electron beam fired without the shielding in place.

2. **Removed hardware interlocks:** Previous Therac models had hardware safety
   interlocks; Therac-25 relied entirely on software checks.

3. **No defensive programming:** The code did not validate that the turntable
   position matched the selected treatment mode.

4. **Poor error messages:** "MALFUNCTION 54" gave operators no actionable information.

---

## Process Root Causes

- No independent code review.
- Inadequate testing of edge cases (rapid operator input sequences).
- Over-reliance on software for safety-critical functions.
- Denial and delay in investigating reported incidents.

---

## Human Factors

- Operators trusted the machine; error messages were cryptic.
- No clear procedure for responding to "MALFUNCTION" errors.
- Patients had no way to verify or override the machine.

---

## Consequences

- 3 deaths, 3 severe injuries.
- AECL faced lawsuits and regulatory action.
- The case is now a standard teaching example in software safety courses.

---

## What Standard Practice Would Have Prevented It

| Practice | How it helps |
|---|---|
| Formal code review | Catch race conditions before deployment |
| Hazard analysis (FMEA, FTA) | Identify unsafe states and add interlocks |
| Defensive programming | Validate all invariants, even "impossible" ones |
| Meaningful error messages | Enable operators to respond appropriately |
| Hardware interlocks | Fail-safe even if software fails |

---

## What HQMS Did Differently

| Therac-25 Issue | HQMS Mitigation |
|---|---|
| Race condition on shared state | Atomic conditional UPDATE (`claim`) with retry; concurrency test × 10 runs (NFR-02) |
| No state validation | Pure `domain.py` with explicit `ALLOWED` transitions; `assert_transition` raises on illegal states (FR-09) |
| No audit trail | Append-only `queue_events` table logs every state change immutably (FR-10) |
| No defensive testing | Failure injection: three deliberate bugs introduced and caught by existing tests (Phase 6) |
| Over-reliance on one layer | Layered architecture: domain → service → repository → DB; each layer has its own tests |

---

## References

1. Leveson, N. G., & Turner, C. S. (1993). "An Investigation of the Therac-25 Accidents." *IEEE Computer*, 26(7), 18–41. (Citation, July 1993 publication, June 1985–January 1987 timeframe, at least 6 accidents, data-entry race condition, removed hardware interlocks, and "Malfunction 54" confirmed via web search.)
2. U.S. Food and Drug Administration. (1987). *Safety Alerts and Recalls*. `[VERIFY]` — Confirm exact FDA document title/date.
3. Nancy Leveson. *Safeware: System Safety and Computers* (1995), Chapter 8. `[VERIFY]` — Confirm chapter number/details.

---

## Lesson for HQMS

The Therac-25 failure underscores that **software alone should not be the only safety layer** for critical functions. In HQMS:
- The queue never loses or double-calls a patient because the atomic claim is backed by a database constraint and a concurrency test.
- Every transition is logged immutably; if a bug occurs, the event log can be replayed.
- The state machine is pure and tested exhaustively; illegal transitions raise immediately.

The project deliberately chose conservative, well-understood patterns (atomic conditional update, append-only log, injected clock) over clever optimisation.
