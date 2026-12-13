# API Specification

Base path `/api`. JSON in and out. Swagger at `/docs`.

| Method | Path | Purpose | Success | Errors |
|---|---|---|---|---|
| GET | `/api/health` | Liveness | 200 `{"status":"ok"}` | |
| POST | `/api/patients` | Register patient and create queue entry (FR-01) | 201 entry | 422 |
| GET | `/api/queue` | Waiting list in priority order | 200 list | |
| GET | `/api/queue/snapshot` | Now serving + next 10 waiting (FR-11) | 200 | |
| POST | `/api/queue/call-next` | Body `{doctor_id}`; call next patient (FR-04) | 200 entry | 404 `QUEUE_EMPTY`, 409 `DOCTOR_BUSY`, 404 doctor |
| POST | `/api/queue/{entry_id}/start` | CALLED to IN_SERVICE | 200 | 404, 409 |
| POST | `/api/queue/{entry_id}/complete` | IN_SERVICE to COMPLETED | 200 | 404, 409 |
| POST | `/api/queue/{entry_id}/no-show` | CALLED to NO_SHOW | 200 | 404, 409 |
| POST | `/api/queue/{entry_id}/cancel` | WAITING to CANCELLED | 200 | 404, 409 |

The `/api/queue` response contains WAITING entries in Emergency, Urgent, Routine order, with FIFO ordering inside a triage level. `/api/queue/snapshot` returns `now_serving` (active CALLED/IN_SERVICE entries) and `next` (up to ten WAITING entries in the same priority order).
| GET | `/api/doctors` | List doctors and current entry | 200 | |
| GET | `/api/stats/summary` | Wait, service, throughput, and no-show metrics (FR-12) | 200 | |
| GET | `/api/stats/hourly` | Arrivals and completions grouped by hour | 200 | |
| GET | `/api/events` | Recent event log (`?limit=100`, maximum 1000) | 200 | 422 |
| GET | `/api/stream` | Server-Sent Events of privacy-safe ticket/doctor snapshot | 200 `text/event-stream` | |
| POST | `/api/dev/synthetic` | Generate traffic `{count, seed}` (FR-15), only when `HQMS_DEV=1` | 201 | 404, 422 |

## Schemas

```jsonc
// POST /api/patients request
{ "triage_level": 1 }                      // 1 EMERGENCY, 2 URGENT, 3 ROUTINE

// QueueEntry response
{
  "id": 12, "ticket_code": "U-004", "triage_level": 2, "status": "WAITING",
  "doctor_id": null, "arrived_at": "2026-01-12T09:15:03",
  "called_at": null, "started_at": null, "completed_at": null
}

// Error response (all errors)
{ "error": { "code": "INVALID_TRANSITION", "message": "Cannot go from WAITING to COMPLETED" } }

// GET /api/stats/summary
{
  "total_entries": 240,
  "by_triage": {
    "EMERGENCY": {"count": 20, "wait_mean_min": 2.1, "wait_median_min": 1.8, "wait_p90_min": 4.0},
    "URGENT":    {"count": 80, "wait_mean_min": 14.2, "wait_median_min": 12.0, "wait_p90_min": 28.5},
    "ROUTINE":   {"count": 140, "wait_mean_min": 33.9, "wait_median_min": 30.1, "wait_p90_min": 61.0}
  },
  "service_mean_min": 11.4,
  "throughput_per_hour": 18.5,
  "no_show_rate": 0.06
}
```

Error codes: `NOT_FOUND`, `INVALID_TRANSITION`, `DOCTOR_BUSY`, `QUEUE_EMPTY`, `VALIDATION_ERROR`.

Request validation errors return HTTP 422 using the same envelope: `{ "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed", "details": [...] } }`. `GET /api/queue` ordering and the `/api/queue/snapshot` contents are assembled by `QueueService`; routers do not execute ORM queries.
