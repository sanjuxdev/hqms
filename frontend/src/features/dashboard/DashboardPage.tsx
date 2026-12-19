import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlarmClock,
  ArrowRight,
  ClipboardPlus,
  Gauge,
  Stethoscope,
  UserRound,
} from "lucide-react";

import { api } from "../../api/client";
import {
  Badge,
  Banner,
  Card,
  CardBody,
  CardHeader,
  ConnectionStatus,
  EmptyState,
  ErrorState,
  Skeleton,
  StatCard,
  StatusBadge,
  TriageBadge,
} from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import { useAuth } from "../../auth/AuthProvider";
import { formatMinutes, formatPercent, minutesSince } from "../../lib/format";
import type { MetricsSummary, QueueEntryRow } from "../../api/types";
import { findRoomCodeForDoctor, resolveLiveRoomTitle } from "../live/hospitalFloors";

function weightMeanWait(summary: MetricsSummary | undefined): number | null {
  if (!summary) return null;
  let weighted = 0;
  let count = 0;
  for (const key of ["EMERGENCY", "URGENT", "ROUTINE"] as const) {
    const triage = summary.by_triage[key];
    if (triage?.wait_mean_min != null && triage.count > 0) {
      weighted += triage.wait_mean_min * triage.count;
      count += triage.count;
    }
  }
  return count > 0 ? weighted / count : null;
}

function oldest(waiting: QueueEntryRow[]): QueueEntryRow | null {
  return waiting.reduce<QueueEntryRow | null>((current, entry) => {
    if (!current) return entry;
    return new Date(entry.arrived_at) < new Date(current.arrived_at) ? entry : current;
  }, null);
}

export function DashboardPage() {
  const { user, has } = useAuth();

  const queueQuery = useQuery({ queryKey: ["queue"], queryFn: api.queue, refetchInterval: 5000 });
  const doctorsQuery = useQuery({
    queryKey: ["doctors"],
    queryFn: api.doctors,
    refetchInterval: 5000,
  });
  const summaryQuery = useQuery({
    queryKey: ["stats", "summary"],
    queryFn: () => api.summary(),
    refetchInterval: 20000,
  });

  // The queue API returns true effective-priority order (including aging and
  // emergency tie-breaks); keep that authoritative server order for display.
  const waiting = useMemo(() => queueQuery.data ?? [], [queueQuery.data]);
  const doctors = doctorsQuery.data ?? [];
  const serving = doctors.filter((doctor) => doctor.current_entry);
  const waitMean = weightMeanWait(summaryQuery.data);
  const oldestEntry = useMemo(() => oldest(waiting), [waiting]);
  const oldestMinutes = oldestEntry ? minutesSince(oldestEntry.arrived_at) : null;
  const emergencies = waiting.filter((entry) => entry.triage_level === 1);

  const loading = queueQuery.isLoading || doctorsQuery.isLoading;
  const failed = queueQuery.isError && doctorsQuery.isError;

  return (
    <Page>
      <PageHeader
        eyebrow="Live operations"
        title="Queue command"
        subtitle={`Signed in as ${user?.username ?? "staff"}. Waiting-room state refreshes every few seconds.`}
        actions={
          <>
            <ConnectionStatus state={queueQuery.isError ? "offline" : "live"} />
            {has("queue:register") ? (
              <Link className="btn btn-primary" to="/queue">
                <ClipboardPlus size={16} aria-hidden="true" /> Open queue
              </Link>
            ) : null}
          </>
        }
      />

      {failed ? (
        <ErrorState
          title="The queue API is unreachable"
          description="Check that the FastAPI server is running, then retry."
          onRetry={() => {
            void queueQuery.refetch();
            void doctorsQuery.refetch();
          }}
        />
      ) : (
        <>
          {emergencies.length > 0 ? (
            <Banner tone="error">
              <strong>{emergencies.length} emergency</strong>
              <span>
                {emergencies.length === 1 ? "ticket is" : "tickets are"} waiting. Emergency
                patients are always called ahead of Urgent and Routine.
              </span>
            </Banner>
          ) : oldestMinutes != null && oldestMinutes > 45 ? (
            <Banner tone="warning">
              The oldest waiting ticket has waited {formatMinutes(oldestMinutes)}. Routine
              patients are promoted after the aging threshold.
            </Banner>
          ) : null}

          <section className="kpi-grid" aria-label="Key indicators">
            <StatCard
              label="Waiting"
              value={loading ? "—" : waiting.length}
              hint="in priority order"
              icon={<UserRound size={16} />}
            />
            <StatCard
              label="In service"
              value={loading ? "—" : serving.length}
              hint={`${doctors.filter((d) => d.is_active).length} active rooms · 5 floors`}
              icon={<Stethoscope size={16} />}
            />
            <StatCard
              label="Mean wait"
              value={formatMinutes(waitMean)}
              hint="today, all triage levels"
              icon={<AlarmClock size={16} />}
            />
            <StatCard
              label="No-show rate"
              value={formatPercent(summaryQuery.data?.no_show_rate)}
              hint="today"
              icon={<Gauge size={16} />}
            />
          </section>

          <div className="grid-2">
            <Card>
              <CardHeader
                title="Next in priority order"
                description="Server-ranked effective priority: Emergency first, aging promotions applied, FIFO ties."
                action={
                  has("queue:register") ? (
                    <Link className="btn btn-ghost btn-sm" to="/queue">
                      View all <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  ) : null
                }
              />
              {queueQuery.isLoading ? (
                <CardBody className="stack">
                  {[0, 1, 2, 3].map((row) => (
                    <Skeleton key={row} height={44} />
                  ))}
                </CardBody>
              ) : waiting.length === 0 ? (
                <EmptyState
                  title="No one is waiting"
                  description="New arrivals from the kiosk or reception appear here instantly."
                />
              ) : (
                <ul className="list">
                  {waiting.slice(0, 6).map((entry) => (
                    <li className="list-row" key={entry.id}>
                      <span className="mono" style={{ fontWeight: 700, minWidth: 64 }}>
                        {entry.ticket_code}
                      </span>
                      <TriageBadge level={entry.triage_level} />
                      <span className="list-main">
                        <span className="list-meta">
                          Arrived {minutesSince(entry.arrived_at) != null
                            ? `${formatMinutes(minutesSince(entry.arrived_at))} ago`
                            : "—"}
                        </span>
                      </span>
                      <StatusBadge status={entry.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader
                title="Doctors"
                description="Active consultation rooms across all 5 floors."
                action={
                  <Link className="btn btn-ghost btn-sm" to="/doctors">
                    {doctors.length} suites <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                }
              />
              {doctorsQuery.isLoading ? (
                <CardBody className="stack">
                  {[0, 1, 2].map((row) => (
                    <Skeleton key={row} height={44} />
                  ))}
                </CardBody>
              ) : doctors.length === 0 ? (
                <EmptyState title="No doctors configured" description="Add doctors in the staff page." />
              ) : (
                <ul className="list">
                  {doctors.slice(0, 12).map((doctor) => {
                    const roomTitle = resolveLiveRoomTitle(
                      doctor.name,
                      doctor.department || doctor.name,
                    );
                    const roomCode = findRoomCodeForDoctor({
                      name: doctor.name,
                      department: doctor.department,
                    });
                    return (
                    <li className="list-row" key={doctor.id}>
                      <span className="avatar" aria-hidden="true">
                        {roomTitle.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="list-main">
                        <span className="list-title">{roomTitle}</span>
                        <span className="list-meta">
                          {roomCode ? `${roomCode} · ` : ""}
                          {doctor.is_active ? "On duty" : "Off duty"}
                          {doctor.current_entry ? ` · ${doctor.current_entry.ticket_code}` : ""}
                        </span>
                      </span>
                      {doctor.current_entry ? (
                        <StatusBadge status={doctor.current_entry.status} />
                      ) : (
                        <Badge>Idle</Badge>
                      )}
                    </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid-3">
            {user?.role !== "VIEWER" ? (
              <Card>
                <CardHeader title="Register a patient" description="Three clicks at reception." />
                <CardBody className="stack">
                  <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
                    Pick a triage level, confirm, and the ticket appears in the queue.
                  </p>
                  <Link className="btn btn-secondary" to="/queue">
                    Go to registration
                  </Link>
                </CardBody>
              </Card>
            ) : null}
            <Card>
              <CardHeader title="Priority rules" description="How the queue is ordered." />
              <CardBody className="stack" style={{ gap: "var(--space-2)" }}>
                <div className="row-between">
                  <span className="muted">Emergency</span> <Badge tone="danger">Always first</Badge>
                </div>
                <div className="row-between">
                  <span className="muted">Urgent</span> <Badge tone="warning">Second</Badge>
                </div>
                <div className="row-between">
                  <span className="muted">Routine</span> <Badge tone="success">FIFO</Badge>
                </div>
                <p className="faint" style={{ fontSize: "var(--text-xs)" }}>
                  Aging promotes long waits one level per interval.
                </p>
              </CardBody>
            </Card>
            {user?.role !== "VIEWER" ? (
              <Card>
                <CardHeader title="Today" description="Rolling operational totals." />
                <CardBody className="stack" style={{ gap: "var(--space-2)" }}>
                  <div className="row-between">
                    <span className="muted">Visits</span>
                    <strong className="mono">{summaryQuery.data?.total_entries ?? "—"}</strong>
                  </div>
                  <div className="row-between">
                    <span className="muted">Throughput</span>
                    <strong className="mono">
                      {summaryQuery.data?.throughput_per_hour?.toFixed(1) ?? "—"}/h
                    </strong>
                  </div>
                  <div className="row-between">
                    <span className="muted">Service mean</span>
                    <strong className="mono">
                      {formatMinutes(summaryQuery.data?.service_mean_min)}
                    </strong>
                  </div>
                </CardBody>
              </Card>
            ) : null}
          </div>
        </>
      )}
    </Page>
  );
}
