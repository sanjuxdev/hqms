import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pause, PhoneCall, Play, Search, SlidersHorizontal, Ticket, UserPlus, XCircle } from "lucide-react";

import { ApiError, api } from "../../api/client";
import type { PatientGender, QueueEntryRow } from "../../api/types";
import { useAuth } from "../../auth/AuthProvider";
import { isQueuePaused, setQueuePaused } from "../../services/hospitalStore";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Modal,
  Pagination,
  Select,
  Skeleton,
  StatusBadge,
  TextInput,
  TriageBadge,
  useToast,
  type Column,
} from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import { formatClock, formatDateTime, formatMinutes, minutesSince } from "../../lib/format";

const PAGE_SIZE = 25;
const STATUSES = ["WAITING", "CALLED", "IN_SERVICE", "COMPLETED", "NO_SHOW", "CANCELLED"];
const TRIAGE_NAMES: Record<number, string> = { 1: "Emergency", 2: "Urgent", 3: "Routine" };
const TRIAGE_HINTS: Record<number, string> = {
  1: "Immediate danger to life or limb.",
  2: "Needs attention soon; can wait briefly.",
  3: "Routine visit; served in arrival order.",
};
const GENDER_OPTIONS: Array<{ value: PatientGender; label: string }> = [
  { value: "FEMALE", label: "Female" },
  { value: "MALE", label: "Male" },
  { value: "OTHER", label: "Other / not stated" },
];

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  run: () => Promise<void>;
}

export function QueuePage() {
  const { user, has } = useAuth();
  const [searchParams] = useSearchParams();
  const ticketParam = (searchParams.get("ticket") ?? "").trim();
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [tab, setTab] = useState<"live" | "history">("live");
  const [triage, setTriage] = useState("");
  const [search, setSearch] = useState(ticketParam);
  const [historyStatus, setHistoryStatus] = useState("");
  const [historyTriage, setHistoryTriage] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [historySimulation, setHistorySimulation] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [registering, setRegistering] = useState<number | null>(null);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [registerGender, setRegisterGender] = useState<PatientGender>("OTHER");
  const [doctorForCall, setDoctorForCall] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [paused, setPaused] = useState(() => isQueuePaused());

  const canViewHistory = user?.role !== "DOCTOR";
  const offset = (page - 1) * PAGE_SIZE;

  const queueQuery = useQuery({
    queryKey: ["queue"],
    queryFn: api.queue,
    refetchInterval: 5000,
  });
  const doctorsQuery = useQuery({
    queryKey: ["doctors"],
    queryFn: api.doctors,
    refetchInterval: 5000,
  });
  const historyQuery = useQuery({
    queryKey: [
      "queue",
      "history",
      page,
      historyStatus,
      historyTriage,
      historySearch,
      historySimulation,
    ],
    queryFn: () => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
      if (historyStatus) params.set("status", historyStatus);
      if (historyTriage) params.set("triage_level", historyTriage);
      if (historySearch) params.set("search", historySearch);
      if (historySimulation) params.set("is_simulation", historySimulation);
      return api.queueEntries(`?${params.toString()}`);
    },
    enabled: tab === "history" && canViewHistory,
  });
  const detailQuery = useQuery({
    queryKey: ["queue", "entry", selectedId],
    queryFn: () => api.entryDetail(selectedId as number),
    enabled: selectedId !== null && canViewHistory,
  });

  const rows = useMemo(() => {
    const all = queueQuery.data ?? [];
    return all.filter((entry) => {
      if (triage && String(entry.triage_level) !== triage) return false;
      if (search && !entry.ticket_code.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [queueQuery.data, triage, search]);

  useEffect(() => {
    if (!ticketParam) return;
    setTab("live");
    setSearch(ticketParam);
    const match = (queueQuery.data ?? []).find(
      (entry) => entry.ticket_code.toLowerCase() === ticketParam.toLowerCase(),
    );
    if (match) setSelectedId(match.id);
  }, [ticketParam, queueQuery.data]);

  const selectedRow =
    detailQuery.data ??
    [...(queueQuery.data ?? []), ...(historyQuery.data?.items ?? [])].find(
      (entry) => entry.id === selectedId,
    ) ??
    null;

  const invalidateLive = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["queue"] }),
      queryClient.invalidateQueries({ queryKey: ["doctors"] }),
      queryClient.invalidateQueries({ queryKey: ["snapshot"] }),
    ]);
  };

  const errorMessage = (failure: unknown, fallback: string) =>
    failure instanceof ApiError ? failure.message : fallback;

  const register = async (level: number) => {
    setRegisterError(null);
    setRegistering(level);
    try {
      const entry =
        registerGender === "OTHER"
          ? await api.registerPatient(level)
          : await api.registerPatient(level, registerGender);
      await invalidateLive();
      setRegisterOpen(false);
      const assignedDoctor =
        entry.doctor_id != null
          ? (doctorsQuery.data ?? []).find((doctor) => doctor.id === entry.doctor_id)
          : undefined;
      push({
        tone: "success",
        title: `Ticket ${entry.ticket_code} registered`,
        message: assignedDoctor
          ? `${TRIAGE_NAMES[level]} priority assigned to ${assignedDoctor.name}.`
          : assignedDoctor === undefined && entry.doctor_id != null
            ? `${TRIAGE_NAMES[level]} priority assigned to room #${entry.doctor_id}.`
            : `${TRIAGE_NAMES[level]} priority added to the queue.`,
      });
    } catch (failure) {
      setRegisterError(errorMessage(failure, "Could not register the patient."));
    } finally {
      setRegistering(null);
    }
  };

  const callNext = async () => {
    const doctorId =
      user?.role === "DOCTOR" ? user.doctor_id : doctorForCall ? Number(doctorForCall) : null;
    if (!doctorId) {
      push({ tone: "warning", title: "Choose a doctor", message: "Select an on-duty doctor first." });
      return;
    }
    setActionBusy(true);
    try {
      const entry = await api.callNext(doctorId);
      await invalidateLive();
      push({
        tone: "success",
        title: `${entry.ticket_code} called`,
        message: `Assigned to room #${doctorId}.`,
      });
    } catch (failure) {
      push({ tone: "error", title: "Call failed", message: errorMessage(failure, "Try again.") });
    } finally {
      setActionBusy(false);
    }
  };

  const runEntryAction = async (
    action: () => Promise<QueueEntryRow>,
    successTitle: string,
  ) => {
    setActionBusy(true);
    try {
      const updated = await action();
      await invalidateLive();
      if (selectedId !== null) {
        await queryClient.invalidateQueries({ queryKey: ["queue", "entry", selectedId] });
      }
      push({ tone: "success", title: successTitle, message: `Ticket ${updated.ticket_code}.` });
    } catch (failure) {
      push({ tone: "error", title: "Action failed", message: errorMessage(failure, "Try again.") });
    } finally {
      setActionBusy(false);
      setPendingConfirm(null);
    }
  };

  const queueColumns: Column<QueueEntryRow>[] = [
    {
      key: "ticket",
      header: "Ticket",
      render: (row) => (
        <span className="row" style={{ gap: "var(--space-2)" }}>
          <span className="mono" style={{ fontWeight: 700 }}>
            {row.ticket_code}
          </span>
          {row.is_simulation ? <Badge tone="warning">SIM</Badge> : null}
        </span>
      ),
    },
    { key: "triage", header: "Priority", render: (row) => <TriageBadge level={row.triage_level} /> },
    { key: "status", header: "Status", render: (row) => <StatusBadge status={row.status} /> },
    {
      key: "arrived",
      header: "Arrived",
      render: (row) => <span className="mono">{formatClock(row.arrived_at)}</span>,
      numeric: true,
    },
    {
      key: "waited",
      header: "Waited",
      render: (row) => <span className="mono">{formatMinutes(minutesSince(row.arrived_at))}</span>,
      numeric: true,
    },
    {
      key: "actions",
      header: "",
      render: (row) => (
        <Button size="sm" variant="ghost" onClick={() => setSelectedId(row.id)}>
          Details
        </Button>
      ),
    },
  ];

  const historyColumns: Column<QueueEntryRow>[] = [
    {
      key: "ticket",
      header: "Ticket",
      render: (row) => (
        <span className="row" style={{ gap: "var(--space-2)" }}>
          <span className="mono" style={{ fontWeight: 700 }}>
            {row.ticket_code}
          </span>
          {row.is_simulation ? <Badge tone="warning">SIM</Badge> : null}
        </span>
      ),
    },
    { key: "triage", header: "Priority", render: (row) => <TriageBadge level={row.triage_level} /> },
    { key: "status", header: "Status", render: (row) => <StatusBadge status={row.status} /> },
    {
      key: "arrived",
      header: "Arrived",
      render: (row) => <span className="mono">{formatDateTime(row.arrived_at)}</span>,
    },
    {
      key: "waited",
      header: "Waited",
      render: (row) => <span className="mono">{formatMinutes(minutesSince(row.arrived_at))}</span>,
      numeric: true,
    },
    {
      key: "actions",
      header: "",
      render: (row) => (
        <Button size="sm" variant="ghost" onClick={() => setSelectedId(row.id)}>
          Details
        </Button>
      ),
    },
  ];

  const activeDoctors = (doctorsQuery.data ?? []).filter((doctor) => doctor.is_active);
  const doctorCalling = user?.role === "DOCTOR";
  const canTransition = has("queue:transition");

  return (
    <Page>
      <PageHeader
        eyebrow="Operations"
        title="Live queue"
        subtitle="Waiting tickets in true effective-priority order: aging promotions included, Emergency ahead, FIFO ties."
        actions={
          <>
            <Badge tone={paused ? "warning" : "accent"}>
              {paused ? "Queue paused" : `${rows.length} waiting`}
            </Badge>
            {has("queue:call") ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const next = setQueuePaused(!paused);
                  setPaused(next);
                  push({
                    tone: next ? "warning" : "success",
                    title: next ? "Queue paused" : "Queue resumed",
                    message: next ? "New calls are held until resumed." : "Normal queue calling resumed.",
                  });
                }}
                leadingIcon={paused ? <Play size={14} /> : <Pause size={14} />}
              >
                {paused ? "Resume queue" : "Pause queue"}
              </Button>
            ) : null}
            {has("queue:call") ? (
              <Button
                variant="secondary"
                disabled={paused}
                loading={actionBusy}
                onClick={() => void callNext()}
                leadingIcon={<PhoneCall size={16} />}
              >
                Call next
              </Button>
            ) : null}
            {has("queue:register") ? (
              <Link className="btn btn-outline" to="/admin/generate-token">
                <Ticket size={15} aria-hidden="true" /> Generate Token
              </Link>
            ) : null}
            {has("queue:register") ? (
              <Button
                variant="primary"
                onClick={() => {
                  setRegisterError(null);
                  setRegisterOpen(true);
                }}
              >
                <UserPlus size={16} aria-hidden="true" /> Register patient
              </Button>
            ) : null}
          </>
        }
      />

      {has("queue:call") && !doctorCalling ? (
        <Card>
          <CardBody className="row wrap" style={{ gap: "var(--space-3)" }}>
            <div className="stack" style={{ gap: "var(--space-1)", minWidth: 220 }}>
              <label className="field-label" htmlFor="call-doctor">
                Call next for doctor
              </label>
              <Select
                id="call-doctor"
                value={doctorForCall}
                onChange={(event) => setDoctorForCall(event.target.value)}
              >
                <option value="">Choose an on-duty doctor</option>
                {activeDoctors.map((doctor) => (
                  <option key={doctor.id} value={doctor.id}>
                    {doctor.name}
                  </option>
                ))}
              </Select>
            </div>
            <span className="faint" style={{ fontSize: "var(--text-xs)", alignSelf: "end" }}>
              One active patient per doctor is enforced by the server.
            </span>
          </CardBody>
        </Card>
      ) : null}

      {doctorCalling ? (
        <Banner tone="info">
          Signed in as {user?.username}. Call-next and transitions apply to your linked room only.
        </Banner>
      ) : null}

      <div className="row wrap" style={{ gap: "var(--space-2)" }}>
        <div className="segmented" role="group" aria-label="Queue view">
          <button
            type="button"
            className="btn"
            aria-pressed={tab === "live"}
            onClick={() => setTab("live")}
          >
            Live queue
          </button>
          {canViewHistory ? (
            <button
              type="button"
              className="btn"
              aria-pressed={tab === "history"}
              onClick={() => setTab("history")}
            >
              History
            </button>
          ) : null}
        </div>
      </div>

      {tab === "live" ? (
        <>
          <Card>
            <CardBody className="row wrap" style={{ gap: "var(--space-3)" }}>
              <span className="row muted" style={{ fontSize: "var(--text-xs)" }}>
                <SlidersHorizontal size={14} aria-hidden="true" /> Filters
              </span>
              <div className="input-wrap" style={{ maxWidth: 260, flex: "1 1 220px" }}>
                <span
                  className="input-affix"
                  style={{ right: "auto", left: 4, pointerEvents: "none" }}
                >
                  <Search size={15} aria-hidden="true" />
                </span>
                <TextInput
                  aria-label="Search by ticket code"
                  placeholder="Search ticket code"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  style={{ paddingLeft: 36 }}
                />
              </div>
              <Select
                aria-label="Filter by triage"
                value={triage}
                onChange={(event) => setTriage(event.target.value)}
                style={{ maxWidth: 200 }}
              >
                <option value="">All priorities</option>
                <option value="1">Emergency</option>
                <option value="2">Urgent</option>
                <option value="3">Routine</option>
              </Select>
              <span className="grow" />
              <span className="faint" style={{ fontSize: "var(--text-xs)" }}>
                Refreshes every 5s
              </span>
            </CardBody>
          </Card>

          {queueQuery.isLoading ? (
            <Card>
              <CardBody className="stack">
                {[0, 1, 2, 3, 4].map((row) => (
                  <Skeleton key={row} height={42} />
                ))}
              </CardBody>
            </Card>
          ) : queueQuery.isError ? (
            <ErrorState
              title="Queue could not be loaded"
              description="The API did not respond. Retry when the server is back."
              onRetry={() => void queueQuery.refetch()}
            />
          ) : rows.length === 0 ? (
            <EmptyState
              title={queueQuery.data?.length ? "No tickets match these filters" : "The queue is empty"}
              description={
                queueQuery.data?.length
                  ? "Clear the search or priority filter to see the whole queue."
                  : "New kiosk or reception registrations appear here automatically."
              }
            />
          ) : (
            <DataTable
              caption="Waiting queue in priority order"
              columns={queueColumns}
              rows={rows}
              rowKey={(row) => row.id}
            />
          )}
        </>
      ) : (
        <>
          <Card>
            <CardBody className="row wrap" style={{ gap: "var(--space-3)" }}>
              <div className="input-wrap" style={{ maxWidth: 240, flex: "1 1 200px" }}>
                <span
                  className="input-affix"
                  style={{ right: "auto", left: 4, pointerEvents: "none" }}
                >
                  <Search size={15} aria-hidden="true" />
                </span>
                <TextInput
                  aria-label="Search history by ticket code"
                  placeholder="Search ticket code"
                  value={historySearch}
                  onChange={(event) => {
                    setHistorySearch(event.target.value);
                    setPage(1);
                  }}
                  style={{ paddingLeft: 36 }}
                />
              </div>
              <Select
                aria-label="Filter history by status"
                value={historyStatus}
                onChange={(event) => {
                  setHistoryStatus(event.target.value);
                  setPage(1);
                }}
                style={{ maxWidth: 190 }}
              >
                <option value="">All statuses</option>
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status.replaceAll("_", " ")}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter history by triage"
                value={historyTriage}
                onChange={(event) => {
                  setHistoryTriage(event.target.value);
                  setPage(1);
                }}
                style={{ maxWidth: 190 }}
              >
                <option value="">All priorities</option>
                <option value="1">Emergency</option>
                <option value="2">Urgent</option>
                <option value="3">Routine</option>
              </Select>
              <Select
                aria-label="Filter history by origin"
                value={historySimulation}
                onChange={(event) => {
                  setHistorySimulation(event.target.value);
                  setPage(1);
                }}
                style={{ maxWidth: 190 }}
              >
                <option value="">All entries</option>
                <option value="true">Simulation only</option>
                <option value="false">Real patients only</option>
              </Select>
            </CardBody>
          </Card>

          {historyQuery.isLoading ? (
            <Card>
              <CardBody className="stack">
                {[0, 1, 2, 3, 4].map((row) => (
                  <Skeleton key={row} height={42} />
                ))}
              </CardBody>
            </Card>
          ) : historyQuery.isError ? (
            <ErrorState
              title="Queue history could not be loaded"
              onRetry={() => void historyQuery.refetch()}
            />
          ) : (historyQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState
              title="No queue entries match these filters"
              description="History includes completed, no-show, and cancelled visits."
            />
          ) : (
            <>
              <DataTable
                caption="Queue entry history"
                columns={historyColumns}
                rows={historyQuery.data?.items ?? []}
                rowKey={(row) => row.id}
              />
              <Pagination
                page={page}
                pageCount={Math.ceil((historyQuery.data?.total ?? 0) / PAGE_SIZE)}
                total={historyQuery.data?.total ?? 0}
                onPageChange={setPage}
              />
            </>
          )}
        </>
      )}

      <Modal
        open={registerOpen}
        onClose={() => (registering === null ? setRegisterOpen(false) : undefined)}
        title="Register a patient"
        description="Pick a triage level. No name, phone number, or ID is recorded."
      >
        <div className="stack">
          {registerError ? <Banner tone="error">{registerError}</Banner> : null}
          <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
            A ticket code is generated and the entry enters the priority queue immediately.
          </p>
          <div className="field">
            <span className="field-label">Avatar gender (optional)</span>
            <div className="segmented" role="group" aria-label="Avatar gender">
              {GENDER_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="btn btn-sm"
                  aria-pressed={registerGender === option.value}
                  disabled={registering !== null}
                  onClick={() => setRegisterGender(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="field-hint">
              Only selects a generic decorative character in Live 3D. It is not shown on
              public boards and no identifying details are stored.
            </p>
          </div>
          {[1, 2, 3].map((level) => (
            <button
              key={level}
              type="button"
              className={`triage-card triage-card--${level}`}
              disabled={registering !== null}
              onClick={() => void register(level)}
            >
              <span className="triage-card-title">{TRIAGE_NAMES[level]}</span>
              <span className="triage-card-hint">{TRIAGE_HINTS[level]}</span>
              {registering === level ? <span className="spinner" aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
      </Modal>

      <Drawer
        open={selectedId !== null}
        onClose={() => setSelectedId(null)}
        title={selectedRow?.ticket_code ?? "Ticket"}
        description="Anonymous queue entry. No patient identifiers are stored."
      >
        {selectedRow ? (
          <div className="stack">
            <div className="row wrap">
              <TriageBadge level={selectedRow.triage_level} />
              <StatusBadge status={selectedRow.status} />
              {selectedRow.is_simulation ? <Badge tone="warning">SIM</Badge> : null}
            </div>
            <dl className="detail-list">
              <dt>Arrived</dt>
              <dd className="mono">{formatClock(selectedRow.arrived_at)}</dd>
              <dt>Waited</dt>
              <dd className="mono">{formatMinutes(minutesSince(selectedRow.arrived_at))}</dd>
              <dt>Called</dt>
              <dd className="mono">{formatClock(selectedRow.called_at)}</dd>
              <dt>Started</dt>
              <dd className="mono">{formatClock(selectedRow.started_at)}</dd>
              <dt>Doctor</dt>
              <dd>{selectedRow.doctor_id ?? "Unassigned"}</dd>
              <dt>Origin</dt>
              <dd>
                {selectedRow.is_simulation
                  ? `Simulated${selectedRow.source ? ` (${selectedRow.source})` : ""}`
                  : "Real patient"}
              </dd>
            </dl>

            <div className="row wrap" style={{ gap: "var(--space-2)" }}>
              {selectedRow.status === "CALLED" && canTransition ? (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={actionBusy}
                  onClick={() =>
                    void runEntryAction(
                      () => api.startEntry(selectedRow.id),
                      "Service started",
                    )
                  }
                >
                  Start service
                </Button>
              ) : null}
              {selectedRow.status === "IN_SERVICE" && canTransition ? (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={actionBusy}
                  onClick={() =>
                    void runEntryAction(
                      () => api.completeEntry(selectedRow.id),
                      "Visit completed",
                    )
                  }
                >
                  Complete
                </Button>
              ) : null}
              {selectedRow.status === "CALLED" && canTransition ? (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={actionBusy}
                  onClick={() =>
                    setPendingConfirm({
                      title: "Mark as no-show?",
                      description: `Ticket ${selectedRow.ticket_code} will be recorded as NO_SHOW.`,
                      confirmLabel: "Mark no-show",
                      run: async () =>
                        runEntryAction(
                          () => api.noShowEntry(selectedRow.id),
                          "Marked as no-show",
                        ),
                    })
                  }
                >
                  No-show
                </Button>
              ) : null}
              {selectedRow.status === "WAITING" && has("queue:cancel") ? (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={actionBusy}
                  leadingIcon={<XCircle size={14} />}
                  onClick={() =>
                    setPendingConfirm({
                      title: "Cancel waiting ticket?",
                      description: `Ticket ${selectedRow.ticket_code} will be removed from the queue.`,
                      confirmLabel: "Cancel ticket",
                      run: async () =>
                        runEntryAction(
                          () => api.cancelEntry(selectedRow.id),
                          "Ticket cancelled",
                        ),
                    })
                  }
                >
                  Cancel ticket
                </Button>
              ) : null}
            </div>

            {selectedRow.status === "WAITING" && has("queue:override") ? (
              <Card>
                <CardBody className="stack" style={{ gap: "var(--space-2)" }}>
                  <strong>Priority override</strong>
                  <p className="muted" style={{ fontSize: "var(--text-xs)" }}>
                    Admin-only. The change is appended to the audit trail.
                  </p>
                  <div className="row wrap" style={{ gap: "var(--space-2)" }}>
                    {[1, 2, 3].map((level) => (
                      <Button
                        key={level}
                        size="sm"
                        variant={selectedRow.triage_level === level ? "secondary" : "outline"}
                        disabled={actionBusy || selectedRow.triage_level === level}
                        onClick={() =>
                          setPendingConfirm({
                            title: `Override to ${TRIAGE_NAMES[level]}?`,
                            description: `Ticket ${selectedRow.ticket_code} priority changes from ${TRIAGE_NAMES[selectedRow.triage_level]} to ${TRIAGE_NAMES[level]}.`,
                            confirmLabel: "Apply override",
                            run: async () =>
                              runEntryAction(
                                () => api.overridePriority(selectedRow.id, level),
                                "Priority updated",
                              ),
                          })
                        }
                      >
                        {TRIAGE_NAMES[level]}
                      </Button>
                    ))}
                  </div>
                </CardBody>
              </Card>
            ) : null}

            {canViewHistory ? (
              detailQuery.isLoading ? (
                <Skeleton height={90} />
              ) : detailQuery.data ? (
                <div className="stack">
                  <h3 className="modal-title" style={{ fontSize: "var(--text-md)" }}>
                    Append-only timeline
                  </h3>
                  <ol className="timeline">
                    {detailQuery.data.events.map((event) => (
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
              ) : null
            ) : null}
          </div>
        ) : (
          <Skeleton height={80} />
        )}
      </Drawer>

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={pendingConfirm?.title ?? ""}
        description={pendingConfirm?.description}
        confirmLabel={pendingConfirm?.confirmLabel}
        busy={actionBusy}
        onClose={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm) void pendingConfirm.run();
        }}
      />
    </Page>
  );
}
