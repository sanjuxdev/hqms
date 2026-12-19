# Hospital Queue Management System: Research, Architecture & Implementation Plan

## 1. Executive Summary

Traditional hospital queue systems act as **passive ticket dispensers**: they issue sequential numbers and display counts on a screen, leaving staff to notice bottlenecks only after waiting rooms overflow. Modern healthcare operations require **active queue intelligence**—a system that models clinical urgency, multi-stage patient journeys (triage, consultation, diagnostics, pharmacy), and dynamic staff capacity in real time.

This document synthesizes clinical, operational, and software engineering research into a blueprint for a **Hospital Queue Management System (HQMS)** built around one **headless, event-sourced Discrete-Event Simulation (DES) and queue engine**. By decoupling core domain logic from the interface, the platform supports three seamless operating modes—**Automatic Simulation**, **Manual Simulation**, and **Manual Data Entry**—while remaining intuitive for non-technical users and free of "AI slop."

---

## 2. Industry & Clinical Research Findings

### 2.1 Why Traditional Queue Systems Fail at Hospital Scale
According to operational analyses of hospital outpatient departments (OPDs) and emergency rooms ([Staqu](https://www.staqu.com/blogs/queue-management-system-hospitals), [Medium / Aspire Software](https://medium.com/@marketing.aspiresoftware/hospital-queue-management-systems-how-smart-engineering-cuts-er-wait-times-by-40-b4f3e5e46e9a)):
- **Passive documentation vs. active management:** Token machines record that patients are waiting, but cannot alert charge nurses when three doctors are running late simultaneously or when a queue is about to cascade into an afternoon backlog.
- **Non-linear patient journeys:** Unlike retail queues, a single hospital patient often occupies multiple states concurrently (e.g., holding an observation bed while queued for lab results and radiology imaging).
- **Capacity modes:** Hospitals balance four capacity strategies simultaneously—**Lead** (staffing ahead of predictable surges), **Lag** (reactive post-surge expansion), **Match** (real-time flexing of cross-trained staff and flex rooms), and **Adjustment** (short-horizon predictive tuning).

### 2.2 Benchmarks from Commercial Healthcare QMS Platforms
Reviewing production platforms such as [Wavetec](https://www.wavetec.com/blog/queue-management/healthcare/), [Qmatic](https://lp.qmatic.com/comparison-qmatic-vs.-qless), and [Waitwhile](https://waitwhile.com/compare/waitwhile-vs-qmatic/) reveals five essential capabilities that reduce perceived and actual wait times:

| Capability | Operational Purpose | Measurable Impact |
| :--- | :--- | :--- |
| **Unified Intake** | Combines scheduled appointments, walk-ins, kiosks, and mobile QR check-ins in one queue ledger. | Eliminates duplicate registration desks and manual sorting. |
| **Rule-Based Priority Routing** | Automatically routes tickets from triage nurse to doctor, lab, or billing based on service type, priority, and staff availability. | Prevents manual ticket handoffs and misrouted patients. |
| **Live Operational Control Panel** | Displays real-time queue depth, longest waiting time, and station utilization across departments. | Enables managers to open counters or reassign staff before overcrowding peaks. |
| **Two-Way Patient Notifications** | Sends SMS/mobile wait-time estimates, position updates, and room calls; supports "delay visit" holds. | Reduces front-desk interruptions and lowers patient anxiety. |
| **Granular Flow Analytics** | Tracks wait times, service durations, throughput, and abandoned tickets (LWBS) by department and hour. | Grounds staffing and scheduling changes in empirical data. |

### 2.3 Clinical Triage Standard: Emergency Severity Index (ESI)
Hospital queues cannot rely on strict First-Come, First-Served (FCFS) ordering. Clinical acuity must override arrival time. The **Emergency Severity Index (ESI)**—a validated 5-level triage algorithm developed by emergency physicians and maintained by the Emergency Nurses Association and AHRQ ([NCBI Bookshelf](https://www.ncbi.nlm.nih.gov/books/NBK598804/table/ch4.tab3/), [ESI Handbook v5](https://media.emscimprovement.center/documents/Emergency_Severity_Index_Handbook.pdf), [Wikipedia](https://en.wikipedia.org/wiki/Emergency_Severity_Index))—sorts patients using four sequential decision points:

1. **Decision Point A:** Does the patient require immediate life-saving intervention? (If yes -> **ESI 1**)
2. **Decision Point B:** Is this a high-risk situation, confused/lethargic/disoriented, or in severe pain/distress? (If yes -> **ESI 2**)
3. **Decision Point C:** How many distinct types of resources (labs, imaging, IV meds, specialty consults) are anticipated? (None -> **ESI 5**, One -> **ESI 4**, Two or more -> **ESI 3**)
4. **Decision Point D:** Do vital signs warrant upgrading an ESI 3 patient to ESI 2?

| ESI Level | Category | Queue Behavior | Clinical Examples |
| :--- | :--- | :--- | :--- |
| **ESI 1** | Immediate / Resuscitation | Zero wait; preempts active queue immediately | Cardiac arrest, unresponsive, severe respiratory distress |
| **ESI 2** | Emergent / High-Risk | Highest priority queue; rapid room assignment | Cardiac chest pain, acute asthma attack, altered mental status |
| **ESI 3** | Urgent (2+ resources) | Standard priority; needs multiple diagnostic/treatment steps | Abdominal pain, high fever with cough, persistent headache |
| **ESI 4** | Non-urgent (1 resource) | Fast-track eligible; single diagnostic or procedure | Simple laceration (sutures), minor sprain (X-ray) |
| **ESI 5** | Minor (0 resources) | Fast-track / lowest priority; exam or prescription only | Prescription refill, suture removal, minor rash |

### 2.4 Queuing Theory vs. Discrete-Event Simulation (DES)
Academic healthcare operations research ([PMC Patient Flow DES](https://pmc.ncbi.nlm.nih.gov/articles/PMC5711633/), [ResearchGate: Queuing Theory & DES](https://www.researchgate.net/publication/314506683_Queuing_Theory_and_Discrete_Events_Simulation_for_Health_Care), [INFORMS WSC Patient Flow](https://www.informs-sim.org/wsc16papers/173.pdf)) shows why closed-form analytical queuing formulas ($M/M/c$) are insufficient for hospital modeling:
- **Non-stationary arrivals:** Patient arrival rates vary sharply by hour of day and day of week (e.g., Monday morning OPD peaks vs. weekend trauma).
- **Skewed service distributions:** Clinical work-up and treatment times are right-skewed (typically modeled via **lognormal** or **triangular** distributions rather than memoryless exponential times).
- **Downstream coupling:** Emergency department wait times depend directly on inpatient bed availability and boarding delays (clinician handoffs, transport, discharge bottlenecks).

**Design implication:** Use classical queuing theory (**Little's Law**, $L = \lambda W$) for automated sanity-checking and steady-state unit tests, while using **Discrete-Event Simulation (DES)** as the primary simulation engine.

---

## 3. System Architecture: One Headless Engine, Three Modes

To keep the platform clean, testable, and decoupled from any future front-end framework, build a **pure, event-sourced Queue & DES Engine** with zero UI dependencies. All three operating modes act as different **event producers** and **clock drivers** feeding the exact same domain state.

### 3.1 Core Domain Model

#### `PatientVisit`
- `id` (UUID) & `tokenNumber` (human-readable, e.g., `E-104`, `OPD-022`)
- `arrivalTime` (simulation or wall-clock timestamp)
- `esiLevel` (`1 | 2 | 3 | 4 | 5`)
- `status`: `WAITING` | `IN_TRIAGE` | `IN_TREATMENT` | `AWAITING_DIAGNOSTICS` | `DISCHARGED` | `LWBS` (Left Without Being Seen)
- `assignedStationId` (nullable)
- `priorityReason` (string explaining why the patient holds their current position, e.g., *"ESI 2 Emergent — prioritized ahead of ESI 4"*)
- `waitDurationSec` & `serviceDurationSec`

#### `ServiceStation`
- `id` & `name` (e.g., `Triage Bay 1`, `General OPD A`, `Fast-Track`)
- `department`: `TRIAGE` | `EMERGENCY` | `GENERAL_OPD` | `DIAGNOSTICS` | `PHARMACY`
- `capacity`: integer count of active providers/rooms (can be flexed up or down mid-shift)
- `allowedEsiLevels`: array of eligible ESI levels (enables dedicated Fast-Track lanes for ESI 4–5)
- `serviceTimeModel`: `{ distribution: 'FIXED' | 'TRIANGULAR' | 'LOGNORMAL', params: ... }`

#### `QueueEvent` (Immutable Event Log)
Every state change is recorded as an immutable event:
- `eventId`, `timestamp`, `source` (`AUTO_SIM` | `MANUAL_SIM` | `MANUAL_ENTRY`)
- `type`: `PATIENT_ARRIVED` | `TRIAGE_ASSIGNED` | `SERVICE_STARTED` | `SERVICE_COMPLETED` | `STAFF_CAPACITY_CHANGED` | `PRIORITY_OVERRIDDEN` | `PATIENT_ABANDONED`
- `payload`: structured delta + optional `auditReason`

Storing an append-only event log enables **deterministic replay, step-by-step undo/rewind, and side-by-side scenario comparison**.

### 3.2 How the Three Operating Modes Work

| Mode | Clock Driver | Event Producer | Primary Use Case |
| :--- | :--- | :--- | :--- |
| **1. Automatic Simulation** | Automated DES event loop (`1x`–`100x` speed or instant batch run) | **Seeded PRNG** + time-varying Poisson arrival generator + distribution samplers | Stress-testing staffing plans, comparing "what-if" scenarios, observing surge cascades |
| **2. Manual Simulation** | User-controlled clock (`+1 min`, `+5 min`, or `Step to Next Event`) | User actions (inject trauma patient, close a room, reassign patient) + optional background arrivals | Teaching triage mechanics, testing edge cases, interactive "what-if" intervention |
| **3. Manual Data Entry** | Real-time wall clock or imported log timestamps | Keyboard-first intake form, inline status updates, CSV/JSON log importer | Logging real clinic shifts, replaying historical hospital CSVs through the metrics engine |

**Key UX capability — Seamless Mode Switching:** A user should be able to start an **Automatic Simulation**, click **Pause**, switch to **Manual Simulation** to inject a sudden ESI-1 arrival or reduce doctor capacity by 1, step through the next three events to watch the queue re-sort, and then click **Resume** to see the rest of the shift play out.

---

## 4. Making the Platform User-Friendly & Easy to Understand

Hospital staff, students, and operations planners should not need a degree in operations research to use the tool:

1. **Plain clinical language over raw math:** Display *"14 patients/hr arriving vs. 12/hr served (backlogging)"* instead of raw $\lambda > \mu$ symbols in the primary view.
2. **Transparent priority explanations:** Whenever an incoming patient jumps ahead of someone who arrived earlier, attach a clear one-line explanation (*"Prioritized: ESI 2 Emergent ahead of ESI 4 Non-urgent"*) so users never wonder if the queue is broken.
3. **Progressive disclosure of complexity:**
   - **Basic controls (always visible):** Arrival rate preset, active doctors/rooms, shift duration, and mode toggle.
   - **Advanced controls (collapsible):** Lognormal service variance, LWBS abandonment patience threshold, anti-starvation aging weights, and custom PRNG seed.
4. **Realistic clinical presets:** Ship ready-to-run scenarios so new users can explore immediately:
   - *Quiet Tuesday Morning (OPD)* — steady scheduled + walk-in flow
   - *Monday Flu Surge* — high ESI 3–4 volume straining triage and labs
   - *ER Trauma Spike* — multiple ESI 1–2 arrivals preempting general queues
   - *Understaffed Night Shift* — reduced station capacity testing anti-starvation rules

---

## 5. Testing & Verification Strategy

Treat the queue and simulation kernel as deterministic, safety-critical logic before building any UI:

- **Deterministic Replay:** Running the same preset with the same PRNG seed must produce byte-for-byte identical event logs and final KPIs.
- **Patient Conservation Invariant:** Assert on every simulation tick and event transition that:
  $$\text{Total Arrived} = \text{Waiting} + \text{In Service} + \text{Discharged} + \text{Abandoned (LWBS)}$$
  No patient may ever be silently dropped or double-counted.
- **Little's Law Sanity Check:** Configure a simplified steady-state $M/M/c$ test scenario (constant Poisson arrivals, exponential service, single ESI level) and verify that simulated average queue length ($L$) and average wait time ($W$) converge to $L = \lambda W$.
- **Priority & Anti-Starvation Tests:** Verify that ESI-1 patients preempt immediately, same-ESI ties break strictly by FIFO arrival time, and optional aging rules prevent ESI 4–5 patients from starving indefinitely under sustained moderate load.
- **Mode-Transition Edge Cases:** Test pausing an automatic run, manually setting a station's capacity to `0` while a patient is in service (must finish or cleanly hand off without negative wait times), and resuming.
- **CSV/JSON Import Fuzzing:** Validate malformed rows, missing timestamps, out-of-order events, duplicate IDs, and out-of-range ESI scores (`< 1` or `> 5`) with clear row-level error messages.

---

## 6. Guidelines for Avoiding "AI Slop"

AI-assisted software projects frequently suffer from over-engineered abstractions, generic SaaS boilerplate, and decorative "AI" features that add zero operational value ([Anti-AI-Slop Developer Guidelines](https://www.webconsulting.at/en/knowledge-base/5462)). Enforce these rules across code and design:

1. **Strict YAGNI in Architecture:** Do not build speculative microservices, message queues, or complex multi-tenant auth for v1. Keep the core simulation and queue engine as a clean, dependency-free module.
2. **Zero "AI Theater":** Do not add a gratuitous chatbot sidebar, glowing "AI Insights" badges, or LLM-generated prose summarizing numbers that deterministic metrics already state clearly. Display exact, auditable KPIs (median wait, p90 wait, peak queue depth, utilization %, LWBS rate).
3. **Clinically Grounded Copy:** Ban generic filler phrases (*"Optimize your healthcare synergy"*, *"Seamless smart workflows"*) and fake placeholder names. Use real clinical terms (triage, fast-track, LWBS, boarding) and concrete numeric thresholds.
4. **Front-End Discipline (for your upcoming UI design):** Reject generic purple-blue gradients, unmotivated glassmorphism, emoji-cluttered headers, and decorative charts disconnected from live engine state. Every badge, table column, and chart series must map directly to a real `QueueEvent` or `PatientVisit` field.
5. **Automated Quality Gates:** Enforce strict static typing, linting, dead-code detection, and golden-file simulation tests in CI so coding agents cannot introduce unused wrappers or silent fallbacks.

---

## 7. Phased Implementation Plan

1. **Phase 1 — Domain Contracts & Headless Queue Engine:** Implement `PatientVisit`, `ServiceStation`, the ESI + FIFO + aging priority comparator, and the immutable `QueueEvent` log with undo/replay.
2. **Phase 2 — Seeded DES & Unified Clock Controller:** Implement the seeded PRNG, hourly Poisson arrival generator, triangular/lognormal service samplers, and clock controller (`play`, `pause`, `stepNextEvent`, `stepMinutes`, `injectEvent`).
3. **Phase 3 — Manual Data Entry & Import/Export:** Build keyboard-friendly intake commands, live stage transition handlers, priority override logging (with mandatory reason), and strict CSV/JSON import-export.
4. **Phase 4 — Telemetry & Verification Suite:** Build live and post-run KPI aggregators (median/p90 wait by ESI, throughput, station utilization, LWBS rate) and run the full invariant, Little's Law, and fuzz test suite.
5. **Phase 5 — Front-End Binding:** Expose a clean state-subscription and command interface (or REST/WebSocket API if hosted) so your custom front-end design binds directly to the verified engine.
