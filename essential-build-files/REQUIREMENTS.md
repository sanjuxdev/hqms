# Requirements

Tests reference these IDs in their docstrings (e.g. `"""FR-04"""`) so you can show traceability.

## Stakeholders
Reception staff, doctors/nurses, patients (waiting room), hospital administrator.

## Functional requirements

| ID | Requirement | Priority |
|---|---|---|
| FR-01 | Reception can register a patient with a triage level (Emergency, Urgent, Routine) and receive a ticket code. | Must |
| FR-02 | Ticket codes are unique and readable, e.g. `E-001`, `U-014`, `R-103` (prefix = triage, number = daily sequence). | Must |
| FR-03 | Queue order is Emergency, then Urgent, then Routine; within a level, first come first served. | Must |
| FR-04 | A doctor can call the next patient; the system selects by FR-03. | Must |
| FR-05 | A patient can never be called by two doctors; a doctor cannot hold two patients at once. | Must |
| FR-06 | A doctor can start service for a called patient, then complete it. | Must |
| FR-07 | A called patient who does not arrive can be marked No-Show. | Must |
| FR-08 | A waiting patient can be cancelled by reception. | Should |
| FR-09 | Only valid state transitions are allowed (see DATA_MODEL). | Must |
| FR-10 | Every state change is recorded as a timestamped event that is never edited or deleted. | Must |
| FR-11 | A public display shows "now serving" and the next waiting tickets, updating live. | Must |
| FR-12 | Administrators can see average/median/90th-percentile wait time by triage level, throughput per hour, and no-show rate. | Must |
| FR-13 | Called patients who do not start within a grace period are auto-flagged as No-Show. | Should |
| FR-14 | Long-waiting Routine patients are promoted after a configurable time (anti-starvation). | Could |
| FR-15 | The system can generate synthetic patient traffic for demos and tests. | Must |

## Non-functional requirements

| ID | Requirement | Measure |
|---|---|---|
| NFR-01 | Performance | API responses under 300 ms with 500 queue entries |
| NFR-02 | Reliability | No lost or double-called tickets in the concurrency test (50 parallel calls) |
| NFR-03 | Privacy | No personal identifiers stored; synthetic data only |
| NFR-04 | Testability | Domain and service layers at least 85% line coverage |
| NFR-05 | Usability | Reception can register a patient in 3 clicks or fewer |
| NFR-06 | Maintainability | Layered structure, `ruff` clean, docs in sync |
| NFR-07 | Portability | Runs with one command on Windows, macOS, Linux |

## Out of scope
Billing, electronic health records, authentication/roles beyond a simple role selector, SMS notifications, multi-hospital support. (State these in the portfolio as deliberate scope control.)

## Assumptions
Single hospital, single queue shared by all doctors, one patient per doctor at a time, clocks synchronised on one server.
