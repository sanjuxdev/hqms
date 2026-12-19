import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, PhoneCall, Play, SkipForward, Stethoscope, XCircle } from "lucide-react";

import { ApiError, api } from "../../api/client";
import type { QueueEntryRow } from "../../api/types";
import { useAuth } from "../../auth/AuthProvider";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  ProfileAvatar,
  Select,
  Skeleton,
  StatusBadge,
  TriageBadge,
  useToast,
} from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import { formatClock, formatMinutes, minutesSince } from "../../lib/format";

function messageOf(failure: unknown, fallback: string): string {
  return failure instanceof ApiError ? failure.message : fallback;
}

export function DoctorConsolePage() {
  const { user, has } = useAuth();
  const queryClient = useQueryClient();
  const { push } = useToast();
  const [selectedDoctor, setSelectedDoctor] = useState("");
  const [actionInFlight, setActionInFlight] = useState(false);
  const [pendingNoShow, setPendingNoShow] = useState<QueueEntryRow | null>(null);

  const doctorsQuery = useQuery({
    queryKey: ["doctors"],
    queryFn: api.doctors,
    refetchInterval: 5000,
  });
  const queueQuery = useQuery({
    queryKey: ["queue"],
    queryFn: api.queue,
    refetchInterval: 5000,
  });

  const doctors = doctorsQuery.data ?? [];
  const ownDoctorId = user?.doctor_id ?? null;
  const activeDoctorId = user?.role === "DOCTOR" ? ownDoctorId : selectedDoctor ? Number(selectedDoctor) : null;
  const doctor = doctors.find((item) => item.id === activeDoctorId) ?? null;
  const currentEntry = doctor?.current_entry ?? null;
  const waiting = useMemo(() => queueQuery.data ?? [], [queueQuery.data]);

  const canCall = has("queue:call");
  const canTransition = has("queue:transition");
  const loading = doctorsQuery.isLoading || queueQuery.isLoading;
  const failed = doctorsQuery.isError || queueQuery.isError;

  const nextUp = useMemo(() => waiting.slice(0, 5), [waiting]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["doctors"] }),
      queryClient.invalidateQueries({ queryKey: ["queue"] }),
      queryClient.invalidateQueries({ queryKey: ["snapshot"] }),
    ]);
  };

  const runAction = async (action: () => Promise<QueueEntryRow>, successTitle: string) => {
    if (actionInFlight) return;
    setActionInFlight(true);
    try {
      const entry = await action();
      await refresh();
      push({ tone: "success", title: successTitle, message: `Ticket ${entry.ticket_code}.` });
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : "";
      const friendly =
        code === "QUEUE_EMPTY"
          ? "No patients are waiting."
          : code === "DOCTOR_BUSY"
            ? "Finish the current patient before calling another."
            : code === "DOCTOR_OFF_DUTY"
              ? "This room is off duty."
              : messageOf(failure, "The action could not be completed.");
      push({ tone: "error", title: "Action failed", message: friendly });
    } finally {
      setActionInFlight(false);
      setPendingNoShow(null);
    }
  };

  const callNext = () => {
    if (!activeDoctorId) {
      push({
        tone: "warning",
        title: "Choose a room",
        message: "Select the doctor or room you are working in.",
      });
      return;
    }
    void runAction(() => api.callNext(activeDoctorId), "Patient called");
  };

  const start = () => {
    if (currentEntry) void runAction(() => api.startEntry(currentEntry.id), "Service started");
  };

  const complete = () => {
    if (currentEntry) void runAction(() => api.completeEntry(currentEntry.id), "Visit completed");
  };

  const noShow = () => {
    if (currentEntry) void runAction(() => api.noShowEntry(currentEntry.id), "Marked as no-show");
  };

  return (
    <Page>
      <PageHeader
        eyebrow={doctor?.designation ? `${doctor.department ?? "Specialist"} · ${doctor.designation}` : "Doctor console"}
        title={doctor ? doctor.display_name || doctor.name : "Your room"}
        subtitle="Call the next patient and move the ticket through the visit. One active patient per room."
        actions={
          <>
            {doctor ? (
              <ProfileAvatar
                src={doctor.avatar_url}
                name={doctor.display_name || doctor.name}
                role="DOCTOR"
                size={36}
              />
            ) : null}
            {doctorsQuery.isLoading ? (
              <Badge tone="neutral">Connecting…</Badge>
            ) : (
              <Badge tone={doctor?.is_active ? "success" : "warning"}>
                {doctor ? (doctor.is_active ? "On duty" : "Off duty") : "No room linked"}
              </Badge>
            )}
            <Badge tone="accent">{waiting.length} waiting</Badge>
          </>
        }
      />

      {failed ? (
        <ErrorState
          title="The console could not connect"
          description="Live queue data did not load. Retry when the server is back."
          onRetry={() => {
            void doctorsQuery.refetch();
            void queueQuery.refetch();
          }}
        />
      ) : (
        <>
          {user?.role !== "DOCTOR" ? (
            <Card>
              <CardBody className="row wrap" style={{ gap: "var(--space-3)" }}>
                <div className="stack" style={{ gap: "var(--space-1)", minWidth: 240 }}>
                  <label className="field-label" htmlFor="console-doctor">
                    Working room
                  </label>
                  <Select
                    id="console-doctor"
                    value={selectedDoctor}
                    onChange={(event) => setSelectedDoctor(event.target.value)}
                  >
                    <option value="">Choose a doctor</option>
                    {doctors.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} (#{item.id})
                      </option>
                    ))}
                  </Select>
                </div>
                <span className="faint" style={{ fontSize: "var(--text-xs)", alignSelf: "end" }}>
                  Admins may call for any room; doctors are scoped to their linked room by the
                  server.
                </span>
              </CardBody>
            </Card>
          ) : null}

          {user?.role === "DOCTOR" && !ownDoctorId ? (
            <Banner tone="warning">
              This account is not linked to a doctor or room. Ask an administrator to link it in
              Users &amp; roles.
            </Banner>
          ) : null}

          <div className="grid-2">
            <Card className="card-accent">
              <CardHeader
                title="Current patient"
                description="Ticket codes only. No patient identifiers are stored."
                action={currentEntry ? <StatusBadge status={currentEntry.status} /> : null}
              />
              <CardBody className="stack" style={{ gap: "var(--space-4)" }}>
                {loading ? (
                  <Skeleton height={120} />
                ) : currentEntry ? (
                  <>
                    <div className="console-ticket">
                      <span className="console-ticket-code mono">{currentEntry.ticket_code}</span>
                      <TriageBadge level={currentEntry.triage_level} />
                    </div>
                    <dl className="detail-list">
                      <dt>Arrived</dt>
                      <dd className="mono">{formatClock(currentEntry.arrived_at)}</dd>
                      <dt>Called</dt>
                      <dd className="mono">{formatClock(currentEntry.called_at)}</dd>
                      <dt>Waiting</dt>
                      <dd className="mono">
                        {formatMinutes(minutesSince(currentEntry.arrived_at))}
                      </dd>
                    </dl>
                  </>
                ) : (
                  <EmptyState
                    title="No active patient"
                    description={
                      doctor
                        ? "Call the next waiting ticket when you are ready."
                        : "Choose a room above to begin."
                    }
                  />
                )}

                <div className="console-actions">
                  <Button
                    variant="primary"
                    size="lg"
                    loading={actionInFlight}
                    disabled={actionInFlight || !canCall || Boolean(currentEntry) || waiting.length === 0}
                    leadingIcon={<PhoneCall size={18} />}
                    onClick={callNext}
                  >
                    Call next
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    disabled={actionInFlight || !canTransition || currentEntry?.status !== "CALLED"}
                    leadingIcon={<Play size={18} />}
                    onClick={start}
                  >
                    Start
                  </Button>
                  <Button
                    variant="primary"
                    size="lg"
                    disabled={
                      actionInFlight || !canTransition || currentEntry?.status !== "IN_SERVICE"
                    }
                    leadingIcon={<CheckCircle2 size={18} />}
                    onClick={complete}
                  >
                    Complete
                  </Button>
                  <Button
                    variant="danger"
                    size="lg"
                    disabled={actionInFlight || !canTransition || currentEntry?.status !== "CALLED"}
                    leadingIcon={<XCircle size={18} />}
                    onClick={() => {
                      if (currentEntry) setPendingNoShow(currentEntry);
                    }}
                  >
                    No-show
                  </Button>
                </div>
                {actionInFlight ? (
                  <p className="faint" role="status" style={{ fontSize: "var(--text-xs)" }}>
                    Working…
                  </p>
                ) : null}
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Next up"
                description="Server-ranked effective priority (aging applied): Emergency ahead, FIFO ties."
                action={<SkipForward size={16} aria-hidden="true" />}
              />
              <CardBody className="stack" style={{ gap: "var(--space-2)" }}>
                {loading ? (
                  <>
                    {[0, 1, 2, 3].map((row) => (
                      <Skeleton key={row} height={44} />
                    ))}
                  </>
                ) : nextUp.length === 0 ? (
                  <EmptyState
                    title="The waiting room is empty"
                    description="New kiosk or reception arrivals appear here automatically."
                  />
                ) : (
                  <ol className="console-next">
                    {nextUp.map((entry, index) => (
                      <li key={entry.id} className="console-next-row">
                        <span className="console-next-pos mono">{index + 1}</span>
                        <span className="mono" style={{ fontWeight: 700 }}>
                          {entry.ticket_code}
                        </span>
                        <TriageBadge level={entry.triage_level} />
                        <span className="grow" />
                        <span className="faint mono" style={{ fontSize: "var(--text-xs)" }}>
                          {formatMinutes(minutesSince(entry.arrived_at))}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                {waiting.length > nextUp.length ? (
                  <p className="faint" style={{ fontSize: "var(--text-xs)" }}>
                    +{waiting.length - nextUp.length} more waiting
                  </p>
                ) : null}
                <div className="row muted" style={{ fontSize: "var(--text-xs)" }}>
                  <Stethoscope size={14} aria-hidden="true" /> Refreshes every 5 seconds, and
                  immediately on queue events.
                </div>
              </CardBody>
            </Card>
          </div>
        </>
      )}

      <ConfirmDialog
        open={pendingNoShow !== null}
        title="Mark this ticket as no-show?"
        description={`Ticket ${pendingNoShow?.ticket_code ?? ""} will be recorded as NO_SHOW and the room is freed.`}
        confirmLabel="Mark no-show"
        busy={actionInFlight}
        onClose={() => setPendingNoShow(null)}
        onConfirm={noShow}
      />
    </Page>
  );
}
