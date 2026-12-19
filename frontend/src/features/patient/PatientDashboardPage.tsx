import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarPlus, Clock3, Radio, Ticket } from "lucide-react";

import { api } from "../../api/client";
import { snapshotTicket, type Snapshot } from "../../api/types";
import { Badge, Card, CardBody, CardHeader, ProfileAvatar } from "../../design/primitives";
import { loadAppointments, type AppointmentRecord } from "../../services/hospitalStore";
import { SKETCHES } from "../public/sketches";
import { PublicShell } from "./PublicShell";

export function PatientDashboardPage() {
  const [appointments] = useState<AppointmentRecord[]>(() => loadAppointments());
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  useEffect(() => {
    let active = true;
    const poll = () => {
      api
        .snapshot()
        .then((data) => {
          if (active) setSnapshot(data);
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const upcoming =
    appointments.find((item) => item.status === "Waiting" || item.status === "Called") ??
    appointments[0];
  const nowServing = snapshot?.now_serving?.[0]
    ? snapshotTicket(snapshot.now_serving[0])
    : "C-019";
  const aheadCount = snapshot?.next?.length ?? 5;
  const estWait = aheadCount * 5;

  return (
    <PublicShell>
      <div className="vita-patient-page">
        <section className="vita-info-hero vita-info-hero--compact" aria-labelledby="patient-dashboard-title">
          <div className="vita-info-copy">
            <p className="eyebrow">Patient Portal</p>
            <h1 id="patient-dashboard-title">Good morning, Alex.</h1>
            <p>Your healthcare journey, made simpler with live queue updates and instant booking.</p>
            <div className="row wrap" style={{ gap: "var(--space-2)" }}>
              <Link className="vita-dark-pill" to="/patient/book-appointment">
                <CalendarPlus size={14} aria-hidden="true" /> Book Appointment
              </Link>
              <Link className="btn btn-outline btn-sm" to="/patient/track-queue">
                <Radio size={14} aria-hidden="true" /> Track My Queue
              </Link>
            </div>
          </div>
          <div className="vita-info-visual" aria-hidden="true">
            <img src={SKETCHES.familyWellness} alt="" />
          </div>
        </section>

        <div className="grid-2">
          <Card className="vita-charcoal-card">
            <CardHeader
              title="Your queue status"
              description="Live estimated turn based on active queue order."
              action={<Badge tone="warning">{upcoming?.status ?? "Waiting"}</Badge>}
            />
            <CardBody className="stack" style={{ gap: "var(--space-4)" }}>
              <div className="row-between" style={{ alignItems: "baseline" }}>
                <div>
                  <span className="vita-dark-num">TOKEN</span>
                  <div className="vita-token-giant">{upcoming?.token ?? "C-024"}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <span className="vita-dark-num">CURRENTLY SERVING</span>
                  <div className="vita-token-sub">{nowServing}</div>
                </div>
              </div>
              <div className="vita-progress-track" aria-hidden="true">
                <div className="vita-progress-fill" style={{ width: "68%" }} />
              </div>
              <div className="row-between" style={{ fontSize: "var(--text-xs)", color: "#d6d1c8" }}>
                <span>People ahead of you: {String(aheadCount).padStart(2, "0")}</span>
                <span>Estimated wait: ~{estWait} minutes</span>
              </div>
              <Link className="vita-peach-pill" to="/patient/track-queue">
                View Live Queue <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Upcoming appointment"
              description="Scheduled consultation details and room assignment."
              action={
                <Badge tone="accent">
                  <Ticket size={12} aria-hidden="true" /> {upcoming?.token ?? "C-024"}
                </Badge>
              }
            />
            <CardBody className="stack" style={{ gap: "var(--space-4)" }}>
              {upcoming ? (
                <>
                  <div className="row" style={{ gap: "var(--space-3)", alignItems: "center" }}>
                    <ProfileAvatar name={upcoming.doctorName} size={52} />
                    <div className="stack" style={{ gap: 2 }}>
                      <strong style={{ fontSize: "var(--text-md)" }}>{upcoming.doctorName}</strong>
                      <span className="muted" style={{ fontSize: "var(--text-xs)" }}>
                        {upcoming.department} · {upcoming.appointmentType}
                      </span>
                    </div>
                  </div>
                  <dl className="detail-list">
                    <dt>Date</dt>
                    <dd className="mono">{upcoming.date}</dd>
                    <dt>Time</dt>
                    <dd className="mono">{upcoming.time}</dd>
                    <dt>Status</dt>
                    <dd>{upcoming.status}</dd>
                  </dl>
                  <div className="row wrap" style={{ gap: "var(--space-2)" }}>
                    <Link className="btn btn-primary btn-sm" to="/patient/track-queue">
                      View details
                    </Link>
                    <Link className="btn btn-outline btn-sm" to="/patient/book-appointment">
                      Reschedule / Book new
                    </Link>
                  </div>
                </>
              ) : (
                <p className="muted">No upcoming appointments scheduled.</p>
              )}
            </CardBody>
          </Card>
        </div>

        <section className="vita-quick-actions" aria-label="Quick actions">
          <Link className="vita-quick-card" to="/patient/book-appointment">
            <CalendarPlus size={18} aria-hidden="true" />
            <div>
              <strong>Book Appointment</strong>
              <span>Choose department, specialist &amp; slot</span>
            </div>
          </Link>
          <Link className="vita-quick-card" to="/patient/book-appointment?type=Walk-in">
            <Ticket size={18} aria-hidden="true" />
            <div>
              <strong>Generate Walk-in Token</strong>
              <span>Immediate same-day queue check-in</span>
            </div>
          </Link>
          <Link className="vita-quick-card" to="/patient/track-queue">
            <Clock3 size={18} aria-hidden="true" />
            <div>
              <strong>Track My Queue</strong>
              <span>Live token progression &amp; wait estimate</span>
            </div>
          </Link>
        </section>

        <section className="vita-editorial-strip" aria-hidden="true">
          <article className="vita-editorial-vignette">
            <div className="vita-editorial-vignette-copy">
              <h3>Family &amp; Preventive Care</h3>
              <p>Simple same-day check-ins and thoughtful guidance for every family member.</p>
            </div>
            <img src={SKETCHES.motherChildCare} alt="" />
          </article>
          <article className="vita-editorial-vignette vita-editorial-vignette--dark">
            <div className="vita-editorial-vignette-copy">
              <h3>Restorative Follow-Up</h3>
              <p>Track visits, appointments, and recovery milestones from one calm view.</p>
            </div>
            <img src={SKETCHES.footOilTherapy} alt="" />
          </article>
        </section>

        <Card>
          <CardHeader title="Recent appointments" description="Your recent visits and tokens." />
          <CardBody>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Doctor</th>
                    <th>Department</th>
                    <th>Token</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {appointments.map((apt) => (
                    <tr key={apt.id}>
                      <td className="mono">{apt.date}</td>
                      <td>{apt.doctorName}</td>
                      <td>{apt.department}</td>
                      <td className="mono" style={{ fontWeight: 700 }}>
                        {apt.token}
                      </td>
                      <td>
                        <Badge
                          tone={
                            apt.status === "Completed"
                              ? "success"
                              : apt.status === "Waiting"
                                ? "warning"
                                : "neutral"
                          }
                        >
                          {apt.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      </div>
    </PublicShell>
  );
}
