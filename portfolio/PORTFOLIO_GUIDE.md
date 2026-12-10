# Software Engineering Portfolio Guide (12 items)

For each item: what to produce, project-specific starting content, and the phase that provides the evidence. Replace all example numbers with your real ones.

---

## 1. Process model comparison  (write in Sprint 1)

Compare 5 models against the project's characteristics.

| Criterion (weight) | Waterfall | V-Model | Spiral | Scrum | Kanban |
|---|---|---|---|---|---|
| Requirements may be refined (5) | 1 | 2 | 4 | 5 | 4 |
| Small team, short timeline (4) | 2 | 2 | 2 | 5 | 4 |
| Strong testing emphasis (5) | 2 | 5 | 3 | 4 | 3 |
| Early working software (4) | 1 | 1 | 3 | 5 | 4 |
| Risk handling (4) | 1 | 2 | 5 | 3 | 2 |
| Documentation fits coursework (3) | 5 | 5 | 3 | 3 | 2 |
| **Weighted total (max 125)** | 46 | 70 | 84 | 106 | 81 |

(Totals = sum of weight x score; recompute with your own scores.)

**Recommended conclusion:** Scrum with V-model style test gates (a hybrid): four one-week sprints, each phase ends in a test gate. Explain why pure waterfall fails (requirements on triage and display will change after UAT) and why pure Scrum needs the gates (patient-safety logic must be verified).

Checklist: criteria justified, one paragraph per model (strengths, weaknesses, fit), a clear final choice, a stated limitation of your choice.

## 2. Requirements document

Start from `docs/REQUIREMENTS.md`, then add: purpose and scope, stakeholders, user stories, acceptance criteria, constraints, assumptions, glossary, traceability to tests.

User story format and examples:
- As a **receptionist**, I want to register a patient in three clicks so that the queue does not build up at the desk. *Accept:* ticket shown, event logged.
- As a **doctor**, I want to call the next patient so that urgent cases are seen first. *Accept:* Emergency before Urgent before Routine, FIFO inside a level.
- As a **patient**, I want to see when my ticket is called on a screen so that I do not need to ask staff.
- As an **administrator**, I want average and 90th-percentile wait by triage level so that I can plan staffing.

Include the data-collection angle: what data is collected (ticket, triage, timestamps), what is not (no names or IDs), why (privacy), and how it is used (analytics).

## 3. Use-case diagram

PlantUML (render at plantuml.com or in VS Code):

```plantuml
@startuml
left to right direction
actor Receptionist
actor Doctor
actor Patient
actor Administrator

rectangle "Hospital Queue Management System" {
  usecase "Register patient" as UC1
  usecase "Cancel waiting ticket" as UC2
  usecase "Call next patient" as UC3
  usecase "Start consultation" as UC4
  usecase "Complete consultation" as UC5
  usecase "Mark no-show" as UC6
  usecase "View now-serving display" as UC7
  usecase "View wait-time analytics" as UC8
  usecase "Generate synthetic data" as UC9
  usecase "Apply triage priority" as UC10
}

Receptionist --> UC1
Receptionist --> UC2
Doctor --> UC3
Doctor --> UC4
Doctor --> UC5
Doctor --> UC6
Patient --> UC7
Administrator --> UC8
Administrator --> UC9
UC1 ..> UC10 : <<include>>
UC3 ..> UC10 : <<include>>
UC6 ..> UC3 : <<extend>>
@enduml
```
Write a one-page use-case description (preconditions, main flow, alternative flows, postconditions) for **Call next patient** and **Register patient**.

## 4. Class diagram

```mermaid
classDiagram
    class TriageLevel { <<enumeration>> EMERGENCY; URGENT; ROUTINE }
    class Status { <<enumeration>> WAITING; CALLED; IN_SERVICE; COMPLETED; NO_SHOW; CANCELLED }
    class Patient { +str id; +int triage_level; +datetime created_at }
    class Doctor { +int id; +str name; +bool is_active }
    class QueueEntry {
        +int id; +str ticket_code; +int triage_level; +str status
        +datetime arrived_at; +datetime called_at; +datetime started_at; +datetime completed_at
    }
    class QueueEvent { +int id; +str event_type; +str from_status; +str to_status; +datetime occurred_at }
    class QueueService {
        +register(triage)
        +call_next(doctor_id)
        +start(entry_id)
        +complete(entry_id)
        +no_show(entry_id)
        +cancel(entry_id)
        +expire_called(now)
        +snapshot()
    }
    class AnalyticsService { +summary(df); +hourly(df); +throughput(df) }
    class QueueRepository { +add_entry(); +claim(); +list_waiting(); +add_event() }
    class Domain { <<module>> +pick_next(); +assert_transition(); +format_ticket() }

    Patient "1" --> "*" QueueEntry
    Doctor "0..1" --> "*" QueueEntry
    QueueEntry "1" --> "1..*" QueueEvent
    QueueService --> QueueRepository
    QueueService ..> Domain
    AnalyticsService ..> QueueEntry
```
Add: relationship explanations, why `Domain` is separate (testability), which design principle each class follows (single responsibility, dependency inversion via injected clock).

## 5. Behavioural / flow model

Include three diagrams:

1. State machine: copy from `docs/DATA_MODEL.md`.
2. Activity flow for **Call next**:
```mermaid
flowchart TD
    A[Doctor presses Call next] --> B{Doctor active?}
    B -- No --> X1[404 Not found]
    B -- Yes --> C{Doctor already has a patient?}
    C -- Yes --> X2[409 Doctor busy]
    C -- No --> D[Load waiting entries]
    D --> E{Any waiting?}
    E -- No --> X3[404 Queue empty]
    E -- Yes --> F[pick_next by triage then arrival]
    F --> G{Atomic claim succeeded?}
    G -- No --> D
    G -- Yes --> H[Set CALLED, log event]
    H --> I[Display updates via SSE]
```
3. Sequence for registration:
```mermaid
sequenceDiagram
    participant K as Kiosk
    participant A as API
    participant S as QueueService
    participant R as Repository
    K->>A: POST /api/patients {triage_level}
    A->>S: register(triage)
    S->>R: add_patient, add_entry
    S->>R: add_event(ARRIVED)
    S-->>A: entry
    A-->>K: 201 ticket_code
```

## 6. Agile board

Evidence: GitHub Projects board (Backlog, Sprint, In Progress, Testing, Done), screenshots at the **start** and **end** of every sprint, the product backlog with story points, sprint goals.

| Sprint | Goal | Story points planned |
|---|---|---|
| 1 | Skeleton + data layer | 8 |
| 2 | Queue rules + API | 21 |
| 3 | UI + live data + analytics | 21 |
| 4 | Hardening + release | 13 |

Add a burndown chart (points remaining per day) built from your own records. Definition of Done = the gate checklist of the phase.

## 7. Sprint reflection

Write one short reflection per sprint (what went well, what did not, what to change), using the Start-Stop-Continue format, plus facts: planned vs completed points, defects found (from `docs/DEFECTS.md`), gate failures and why. Use at least one real incident, e.g. "the concurrency test failed the first time because I forgot the conditional update."

## 8. Risk register

| ID | Risk | Prob (1-5) | Impact (1-5) | Score | Mitigation | Contingency | Status |
|---|---|---|---|---|---|---|---|
| R1 | Double-called patient (race condition) | 3 | 5 | 15 | Atomic conditional update, concurrency test | Manual override: cancel and re-register | Mitigated Phase 2/6 |
| R2 | Real patient data used in demo | 2 | 5 | 10 | Synthetic only, no PII columns, NFR-03 test | Delete DB, regenerate | Mitigated |
| R3 | Low-priority patients starve | 3 | 4 | 12 | Aging rule (FR-14) | Raise priority manually | Open until Phase 6 |
| R4 | Team member unavailable | 3 | 3 | 9 | Pair on core service, small tasks | Re-split backlog | Open |
| R5 | Scope creep (auth, SMS) | 4 | 3 | 12 | Out-of-scope list, backlog grooming | Drop Could items | Open |
| R6 | SQLite write contention | 2 | 3 | 6 | Short transactions, retry | Switch to PostgreSQL via config | Open |
| R7 | Display shows stale data after server hiccup | 3 | 3 | 9 | SSE with polling fallback | Refresh instruction | Mitigated Phase 5 |
| R8 | Timezone/clock bugs in wait times | 3 | 4 | 12 | UTC everywhere, injected clock, tests | Recompute from events | Mitigated Phase 2 |
| R9 | AI-generated code contains defects | 4 | 3 | 12 | Tests first, review each file, gates | Revert to last tag | Open |
| R10 | Deadline slip | 3 | 4 | 12 | Phase gates expose delay early; Could items droppable | Cut FR-14 | Open |

Add a probability-impact grid and update the register at the end of each sprint (show status changes).

## 9. Project estimation

**Story points (bottom-up):** P0 3, P1 5, P2 13, P3 8, P4 8, P5 13, P6 8, P7 5 = **63 points**. With a planned velocity of about 16 points per one-week sprint, that is about 4 sprints. After Sprint 1, replace the guess with your **measured velocity** and re-forecast.

**Basic COCOMO (organic mode), as a comparison:** Effort = 2.4 x (KLOC)^1.05 person-months. With about 3 KLOC (app + tests): 2.4 x 3^1.05 = 2.4 x 3.17 = about 7.6 person-months. Compare this with your actual hours and discuss why COCOMO overestimates for small student projects (it assumes industry overhead, documentation and maintenance).

**Optional function points:** count external inputs (register, call-next, start, complete, no-show, cancel = 6), outputs (snapshot, stats, events = 3), inquiries (queue list, doctors = 2), internal files (4 tables), interfaces (0).

Finish with actual vs estimated, and a lessons-learned paragraph.

## 10. Quality checklist

| Area | Check | Evidence |
|---|---|---|
| Requirements | Every Must has a test | traceability grep output |
| Code | `ruff` clean, type hints on public functions | CI log |
| Testing | All gates passed, coverage at least 85% on domain+services | coverage report |
| Design | Layering respected (no ORM in routers) | grep check |
| Security/privacy | No PII, input validated, no `innerHTML` with server text | NFR-03 test |
| Reliability | 50-parallel-call test, 10 consecutive green runs | test log |
| Performance | p95 under 300 ms at 500 entries | LOAD_RESULTS.md |
| Usability | UAT U1-U9 signed | UAT.md |
| Documentation | README, API spec, diagrams current | fresh-clone test |
| Process | Board maintained, tags per phase | git tags |

Mark each as Pass/Fail/Partial with a link to the evidence. Include reviews (peer code review notes) if you have a team.

## 11. Software failure case study

Recommended case: **Therac-25 radiation overdoses (1985-87).** It is well documented and maps to your project: a **race condition** and missing hardware interlocks, over-trust in software, poor error messages, and weak testing. Link it to your double-call risk (R1) and your atomic claim.

Alternative: the UK NHS National Programme for IT (large health IT project failure: scope, stakeholder engagement, contracts).

Structure: (1) what happened (timeline), (2) technical root causes, (3) process root causes, (4) human factors, (5) consequences, (6) what standard practice would have prevented it, (7) **what you did differently in HQMS** (concurrency test, state machine, event log, failure injection from Phase 6), (8) references. Read at least two credible sources (e.g. Leveson and Turner's 1993 IEEE Computer article on Therac-25) and cite them; verify all facts yourself rather than relying on an AI summary.

## 12. Final reflection

Cover: what you built vs. planned, key technical decisions and whether they held up, three real numbers (velocity, test count/coverage, average waits by triage level from your dashboard), what failed and what you learned, how the process model worked in practice, ethics (health data, fairness of triage, AI assistance use, honest disclosure), what you would do next (authentication, PostgreSQL, SMS notifications, multi-queue), and personal skill growth. Keep it honest and specific; avoid generic statements.

---

## Final portfolio checklist

- [ ] 1 Process model comparison with weighted matrix and decision
- [ ] 2 Requirements document with traceability
- [ ] 3 Use-case diagram + 2 descriptions
- [ ] 4 Class diagram with explanation
- [ ] 5 State, activity and sequence diagrams
- [ ] 6 Board screenshots per sprint + burndown
- [ ] 7 Four sprint reflections
- [ ] 8 Risk register updated each sprint
- [ ] 9 Estimation with actual vs estimated
- [ ] 10 Quality checklist with evidence links
- [ ] 11 Failure case study with HQMS lessons
- [ ] 12 Final reflection with real numbers
