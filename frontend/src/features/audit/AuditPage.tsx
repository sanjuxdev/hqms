import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, ShieldCheck } from "lucide-react";

import { api } from "../../api/client";
import type { AuthEventRow, EventRow, QueueEntryDetail } from "../../api/types";
import {
  Badge,
  Card,
  CardBody,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Pagination,
  Select,
  Skeleton,
  Switch,
  Tabs,
  TextInput,
  type Column,
} from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import { formatClock, formatDateTime } from "../../lib/format";
import { formatLiveRoomLabel } from "../live/hospitalFloors";

const EVENT_LABELS: Record<string, string> = {
  ARRIVED: "Patient arrived",
  CALLED: "Called to room",
  STARTED: "Consultation started",
  COMPLETED: "Visit completed",
  NO_SHOW: "Marked no-show",
  CANCELLED: "Ticket cancelled",
  PRIORITY_CHANGED: "Priority updated",
  PREEMPTED: "Moved for emergency",
  LOGIN_SUCCESS: "Signed in",
  LOGIN_FAILED: "Sign-in failed",
  LOGOUT: "Signed out",
  PASSWORD_CHANGED: "Password changed",
  PASSWORD_RESET: "Password reset",
  USER_CREATED: "Account created",
  USER_UPDATED: "Account updated",
  SESSIONS_REVOKED: "All sessions signed out",
  SESSION_REVOKED: "Session signed out",
  SETTINGS_UPDATED: "Settings updated",
  DOCTOR_CREATED: "Room added",
  DOCTOR_UPDATED: "Room updated",
};

const STATUS_LABELS: Record<string, string> = {
  WAITING: "Waiting",
  CALLED: "Called",
  IN_SERVICE: "In room",
  COMPLETED: "Completed",
  NO_SHOW: "No-show",
  CANCELLED: "Cancelled",
};

function friendlyLabel(map: Record<string, string>, raw: string | null | undefined): string {
  if (!raw) return "—";
  return map[raw] ?? raw.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

function friendlyAuditDetail(
  detail: string | null | undefined,
  roomLookup: Map<number, string>,
): { text: string; isSim: boolean } {
  if (!detail) return { text: "—", isSim: false };
  const trimmed = detail.trim();
  const isSim = trimmed.startsWith("sim:") || trimmed.startsWith("sim ") || trimmed === "sim-reset";

  if (trimmed.startsWith("sim:")) return { text: "Auto-simulation patient arrival", isSim: true };
  if (trimmed === "sim-reset") return { text: "Cleared by simulation reset", isSim: true };
  if (trimmed === "sim visit completed") return { text: "Consultation completed", isSim: true };
  if (trimmed === "sim service started") return { text: "Patient entered consultation room", isSim: true };
  if (trimmed === "sim priority queue call") return { text: "Called next from priority queue", isSim: true };
  if (trimmed.startsWith("sim auto-allocated ")) {
    const pid = trimmed.replace("sim auto-allocated ", "");
    return { text: `Auto-assigned patient ${pid}`, isSim: true };
  }
  if (trimmed.startsWith("inherited from ")) {
    const ticket = trimmed.replace("inherited from ", "");
    return { text: `Emergency took over room from ${ticket}`, isSim };
  }
  if (trimmed.startsWith("preempted by ")) {
    const ticket = trimmed.replace("preempted by ", "");
    return { text: `Paused for emergency patient ${ticket}`, isSim };
  }
  if (trimmed === "waiting area at full capacity") {
    return { text: "Waiting hall full — could not seat patient", isSim };
  }
  if (trimmed.startsWith("fallback:")) {
    return { text: "Emergency routed to next available room", isSim };
  }
  const docMatch = trimmed.match(/^doctor_id=(\d+)$/);
  if (docMatch) {
    const id = Number(docMatch[1]);
    return { text: roomLookup.get(id) ?? `Clinic room #${id}`, isSim: false };
  }
  return { text: trimmed.replace(/_/g, " "), isSim };
}

const TABS = [
  { id: "queue", label: "Queue events" },
  { id: "auth", label: "Sign-in events" },
];

const QUEUE_TYPES = [
  "",
  "ARRIVED",
  "CALLED",
  "STARTED",
  "COMPLETED",
  "NO_SHOW",
  "CANCELLED",
  "PRIORITY_CHANGED",
  "PREEMPTED",
];
const AUTH_TYPES = [
  "",
  "LOGIN_SUCCESS",
  "LOGIN_FAILED",
  "LOGOUT",
  "PASSWORD_CHANGED",
  "PASSWORD_RESET",
  "USER_CREATED",
  "USER_UPDATED",
  "SESSIONS_REVOKED",
  "SESSION_REVOKED",
  "SETTINGS_UPDATED",
  "DOCTOR_CREATED",
  "DOCTOR_UPDATED",
];

const PAGE_SIZE = 25;

function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export function AuditPage() {
  const [tab, setTab] = useState("queue");
  const [page, setPage] = useState(1);
  const [eventType, setEventType] = useState("");
  const [entryId, setEntryId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [simulationOnly, setSimulationOnly] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<QueueEntryDetail | null>(null);
  const [selectedAuth, setSelectedAuth] = useState<AuthEventRow | null>(null);
  const offset = (page - 1) * PAGE_SIZE;

  const queueQuery = useQuery({
    queryKey: ["audit", "queue", page, eventType, entryId, from, to, simulationOnly],
    queryFn: () =>
      api.queueAudit(
        buildQuery({
          limit: PAGE_SIZE,
          offset,
          event_type: eventType,
          entry_id: entryId,
          simulation_only: simulationOnly ? "true" : undefined,
          from,
          to,
        }),
      ),
    enabled: tab === "queue",
  });
  const doctorsQuery = useQuery({ queryKey: ["doctors"], queryFn: api.doctors });
  const roomLookup = new Map<number, string>();
  for (const doc of doctorsQuery.data ?? []) {
    roomLookup.set(doc.id, formatLiveRoomLabel(doc.name, doc.department) ?? doc.name);
  }
  const authQuery = useQuery({
    queryKey: ["audit", "auth", page, eventType],
    queryFn: () =>
      api.authEvents(
        buildQuery({ limit: PAGE_SIZE, offset, event_type: eventType }),
      ),
    enabled: tab === "auth",
  });

  const active = tab === "queue" ? queueQuery : authQuery;
  const types = tab === "queue" ? QUEUE_TYPES : AUTH_TYPES;

  const switchTab = (next: string) => {
    setTab(next);
    setPage(1);
    setEventType("");
    setEntryId("");
    setFrom("");
    setTo("");
    setSimulationOnly(false);
  };

  const openEntry = async (entryIdValue: number) => {
    try {
      setSelectedEntry(await api.entryDetail(entryIdValue));
    } catch {
      setSelectedEntry(null);
    }
  };

  const queueColumns: Column<EventRow>[] = [
    {
      key: "when",
      header: "When",
      render: (row) => <span className="mono">{formatDateTime(row.occurred_at)}</span>,
    },
    {
      key: "entry",
      header: "Entry",
      render: (row) => (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => void openEntry(row.entry_id)}
        >
          #{row.entry_id}
        </button>
      ),
      numeric: true,
    },
    {
      key: "type",
      header: "Action",
      render: (row) => <Badge tone="accent">{friendlyLabel(EVENT_LABELS, row.event_type)}</Badge>,
    },
    {
      key: "transition",
      header: "Status change",
      render: (row) => (
        <span style={{ fontSize: "var(--text-xs)", color: "var(--text)" }}>
          {row.from_status ? `${friendlyLabel(STATUS_LABELS, row.from_status)} → ` : ""}
          <strong>{friendlyLabel(STATUS_LABELS, row.to_status)}</strong>
        </span>
      ),
    },
    {
      key: "doctor",
      header: "Room",
      render: (row) =>
        row.doctor_id ? (roomLookup.get(row.doctor_id) ?? `Room #${row.doctor_id}`) : "—",
    },
    {
      key: "detail",
      header: "Summary",
      render: (row) => {
        const info = friendlyAuditDetail(row.detail, roomLookup);
        return (
          <span className="row" style={{ gap: "var(--space-2)", alignItems: "center" }}>
            {info.isSim ? <Badge tone="warning">SIM</Badge> : null}
            <span style={{ fontSize: "var(--text-xs)" }}>{info.text}</span>
          </span>
        );
      },
    },
  ];

  const authColumns: Column<AuthEventRow>[] = [
    {
      key: "when",
      header: "When",
      render: (row) => <span className="mono">{formatDateTime(row.occurred_at)}</span>,
    },
    {
      key: "type",
      header: "Action",
      render: (row) => <Badge tone="accent">{friendlyLabel(EVENT_LABELS, row.event_type)}</Badge>,
    },
    {
      key: "actor",
      header: "Actor",
      render: (row) => (
        <span className="mono" style={{ fontSize: "var(--text-xs)" }}>
          {row.actor_user_id ? row.actor_user_id.slice(0, 8) : "—"}
        </span>
      ),
    },
    {
      key: "target",
      header: "Target",
      render: (row) => (
        <span className="mono" style={{ fontSize: "var(--text-xs)" }}>
          {row.target_user_id ? row.target_user_id.slice(0, 8) : "—"}
        </span>
      ),
    },
    {
      key: "details",
      header: "",
      render: (row) => (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedAuth(row)}>
          Details
        </button>
      ),
    },
  ];

  return (
    <Page>
      <PageHeader
        eyebrow="Governance"
        title="Audit log"
        subtitle="Every queue state change and sign-in event is append-only. Records can never be edited or deleted."
        actions={<Badge tone="warning">Append-only</Badge>}
      />

      <Card>
        <CardBody style={{ paddingBottom: 0 }}>
          <Tabs tabs={TABS} value={tab} onChange={switchTab} label="Audit event source" />
        </CardBody>

        <CardBody className="row wrap" style={{ gap: "var(--space-3)" }}>
          <Select
            aria-label="Filter by event type"
            value={eventType}
            onChange={(event) => {
              setEventType(event.target.value);
              setPage(1);
            }}
            style={{ maxWidth: 220 }}
          >
            <option value="">All event types</option>
            {types
              .filter((type) => type)
              .map((type) => (
                <option key={type} value={type}>
                  {type.replaceAll("_", " ")}
                </option>
              ))}
          </Select>

          {tab === "queue" ? (
            <>
              <div className="input-wrap" style={{ maxWidth: 190 }}>
                <span
                  className="input-affix"
                  style={{ right: "auto", left: 4, pointerEvents: "none" }}
                >
                  <Search size={15} aria-hidden="true" />
                </span>
                <TextInput
                  aria-label="Filter by entry id"
                  placeholder="Entry id"
                  inputMode="numeric"
                  value={entryId}
                  onChange={(event) => {
                    setEntryId(event.target.value.replace(/[^0-9]/g, ""));
                    setPage(1);
                  }}
                  style={{ paddingLeft: 36 }}
                />
              </div>
              <div style={{ maxWidth: 170 }}>
                <label className="sr-only" htmlFor="audit-from">
                  From date
                </label>
                <TextInput
                  id="audit-from"
                  type="date"
                  value={from}
                  onChange={(event) => {
                    setFrom(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <div style={{ maxWidth: 170 }}>
                <label className="sr-only" htmlFor="audit-to">
                  To date
                </label>
                <TextInput
                  id="audit-to"
                  type="date"
                  value={to}
                  onChange={(event) => {
                    setTo(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <Switch
                checked={simulationOnly}
                onChange={(checked) => {
                  setSimulationOnly(checked);
                  setPage(1);
                }}
                label="Simulation events only"
              />
            </>
          ) : (
            <span className="row muted" style={{ fontSize: "var(--text-xs)" }}>
              <ShieldCheck size={14} aria-hidden="true" /> Sign-in events are retained for 365 days.
            </span>
          )}
        </CardBody>

        {active.isLoading ? (
          <CardBody className="stack">
            {[0, 1, 2, 3, 4].map((row) => (
              <Skeleton key={row} height={40} />
            ))}
          </CardBody>
        ) : active.isError ? (
          <ErrorState
            title="Audit events could not be loaded"
            onRetry={() => void active.refetch()}
          />
        ) : (active.data?.items.length ?? 0) === 0 ? (
          <EmptyState
            title="No events match this filter"
            description="Queue and account activity is recorded automatically as it happens."
          />
        ) : (
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} style={{ padding: "var(--space-4)" }}>
            {tab === "queue" ? (
              <DataTable
                caption="Queue audit events"
                columns={queueColumns}
                rows={queueQuery.data?.items ?? []}
                rowKey={(row) => row.id}
              />
            ) : (
              <DataTable
                caption="Sign-in and account audit events"
                columns={authColumns}
                rows={authQuery.data?.items ?? []}
                rowKey={(row) => row.id}
              />
            )}
            <Pagination
              page={page}
              pageCount={Math.ceil((active.data?.total ?? 0) / PAGE_SIZE)}
              total={active.data?.total ?? 0}
              onPageChange={setPage}
            />
          </div>
        )}
      </Card>

      <Drawer
        open={selectedEntry !== null}
        onClose={() => setSelectedEntry(null)}
        title={selectedEntry?.ticket_code ?? "Ticket history"}
        description="Anonymous queue entry. No patient identifiers are stored."
      >
        {selectedEntry ? (
          <div className="stack">
            <dl className="detail-list">
              <dt>Priority</dt>
              <dd>{selectedEntry.triage_level}</dd>
              <dt>Status</dt>
              <dd>{selectedEntry.status}</dd>
              <dt>Arrived</dt>
              <dd className="mono">{formatClock(selectedEntry.arrived_at)}</dd>
              <dt>Called</dt>
              <dd className="mono">{formatClock(selectedEntry.called_at)}</dd>
              <dt>Started</dt>
              <dd className="mono">{formatClock(selectedEntry.started_at)}</dd>
              <dt>Completed</dt>
              <dd className="mono">{formatClock(selectedEntry.completed_at)}</dd>
              <dt>Simulation</dt>
              <dd>
                {selectedEntry.is_simulation
                  ? `Yes${selectedEntry.source ? ` (${selectedEntry.source})` : ""}`
                  : "No"}
              </dd>
            </dl>
            <h3 className="modal-title" style={{ fontSize: "var(--text-md)" }}>
              Append-only timeline
            </h3>
            <ol className="timeline">
              {selectedEntry.events.map((event) => (
                <li key={event.id} className="timeline-row">
                  <span className="mono">{formatDateTime(event.occurred_at)}</span>
                  <Badge tone="accent">{event.event_type}</Badge>
                  <span className="muted">
                    {event.from_status ?? "—"} → {event.to_status}
                    {event.detail ? ` · ${event.detail}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </Drawer>

      <Drawer
        open={selectedAuth !== null}
        onClose={() => setSelectedAuth(null)}
        title={selectedAuth?.event_type.replaceAll("_", " ") ?? "Sign-in event"}
        description="Append-only account audit record."
      >
        {selectedAuth ? (
          <dl className="detail-list">
            <dt>When</dt>
            <dd className="mono">{formatDateTime(selectedAuth.occurred_at)}</dd>
            <dt>Actor</dt>
            <dd className="mono">{selectedAuth.actor_user_id ?? "—"}</dd>
            <dt>Target</dt>
            <dd className="mono">{selectedAuth.target_user_id ?? "—"}</dd>
            <dt>Detail</dt>
            <dd>{selectedAuth.detail ?? "—"}</dd>
          </dl>
        ) : null}
      </Drawer>
    </Page>
  );
}
