# 2. Requirements Document

See `docs/REQUIREMENTS.md` for the full specification with FR/NFR IDs.

## Purpose and Scope

HQMS is a hospital queue management system that registers patients by triage level,
manages their queue journey from arrival to completion, and produces wait-time
analytics. Scope: single hospital, single shared queue, anonymised patients.

Out of scope: billing, electronic health records, authentication, SMS notifications,
multi-hospital support.

## Stakeholders

| Stakeholder | Interest |
|---|---|
| Reception staff | Register patients quickly; cancel tickets |
| Doctors/nurses | Call next patient; start and complete consultations |
| Patients | See their ticket called on a display |
| Administrator | View wait-time analytics; manage synthetic demos |

## User Stories

1. **As a receptionist**, I want to register a patient with one triage button in under 3 clicks so that the queue moves quickly. *Accept:* ticket displayed, ARRIVED event logged.

2. **As a doctor**, I want to call the next patient so that the highest-priority case is seen first. *Accept:* Emergency before Urgent before Routine; FIFO within level.

3. **As a patient**, I want to see my ticket appear on the waiting-room screen when called so that I know when to proceed. *Accept:* SSE live update within 1 second.

4. **As an administrator**, I want mean and 90th-percentile wait times by triage level so that I can plan staffing. *Accept:* dashboard charts populate from the event log.

## Data Collection

| Data stored | Purpose |
|---|---|
| Ticket code (E-001, U-014, etc.) | Unique identifier, displayed to patient |
| Triage level | Priority ordering |
| Timestamps (arrived, called, started, completed) | Wait-time analytics |

**Not stored:** names, phone numbers, national IDs. Reason: privacy; no health data.

## Traceability

Every Must requirement (FR-01..FR-07, FR-09..FR-12, FR-15, NFR-02..NFR-07) has at least one automated test. See `docs/TRACEABILITY.md` for the full matrix.
