import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Bell, CalendarPlus, RefreshCw } from "lucide-react";

import { api } from "../../api/client";
import type { Snapshot } from "../../api/types";
import { snapshotTicket } from "../../api/types";
import { Badge, Button, Card, CardBody, CardHeader, Switch } from "../../design/primitives";
import { loadAppointments } from "../../services/hospitalStore";
import { SKETCHES } from "../public/sketches";
import { PublicShell } from "./PublicShell";

export function TrackQueuePage() {
  const [searchParams] = useSearchParams();
  const appointments = loadAppointments();
  const activeToken =
    searchParams.get("token") ||
    appointments.find((a) => a.status === "Waiting" || a.status === "Called")?.token ||
    "C-024";

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>(() => new Date().toLocaleTimeString());
  const [notifySms, setNotifySms] = useState(true);
  const [notifySound, setNotifySound] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const fetchSnapshot = async () => {
    setRefreshing(true);
    try {
      const data = await api.snapshot();
      setSnapshot(data);
      setLastUpdated(new Date().toLocaleTimeString());
    } catch {
      // Preserve last known state offline.
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void fetchSnapshot();
    const timer = window.setInterval(() => void fetchSnapshot(), 4000);
    return () => window.clearInterval(timer);
  }, []);

  const servingToken = snapshot?.now_serving?.[0]
    ? snapshotTicket(snapshot.now_serving[0])
    : "C-019";
  const nextList = snapshot?.next?.length
    ? snapshot.next.slice(0, 4).map(snapshotTicket)
    : ["C-020", "C-021", "C-022", "C-023"];
  const positionIndex = nextList.indexOf(activeToken);
  const aheadCount = positionIndex >= 0 ? positionIndex + 1 : nextList.length + 1;
  const estimatedMinutes = aheadCount * 5;
  const matchedApt = appointments.find((a) => a.token === activeToken) ?? appointments[0];

  return (
    <PublicShell>
      <div className="vita-patient-page">
        <section className="vita-info-hero vita-info-hero--compact" aria-labelledby="track-queue-title">
          <div className="vita-info-copy">
            <p className="eyebrow">Live Queue Tracking</p>
            <h1 id="track-queue-title">Your Place in the Queue</h1>
            <p>Anonymous token progression updates automatically every few seconds.</p>
            <div className="row wrap" style={{ gap: "var(--space-2)", alignItems: "center" }}>
              <span className="muted mono" style={{ fontSize: "var(--text-xs)" }}>
                Updated {lastUpdated}
              </span>
              <Button variant="outline" size="sm" loading={refreshing} onClick={() => void fetchSnapshot()}>
                <RefreshCw size={14} aria-hidden="true" /> Refresh
              </Button>
              <Link className="btn btn-ghost btn-sm" to="/patient/dashboard">
                <ArrowLeft size={14} aria-hidden="true" /> Dashboard
              </Link>
              <Link className="btn btn-primary btn-sm" to="/patient/book-appointment">
                <CalendarPlus size={14} aria-hidden="true" /> Book Visit
              </Link>
            </div>
          </div>
          <div className="vita-info-visual" aria-hidden="true">
            <img src={SKETCHES.recliningRecovery} alt="" />
          </div>
        </section>

        <Card className="vita-charcoal-card">
          <CardBody className="stack" style={{ gap: "var(--space-5)", alignItems: "center", textAlign: "center" }}>
            <Badge tone="warning">{matchedApt?.status ?? "WAITING"}</Badge>
            <div className="vita-token-giant">{activeToken}</div>
            <p style={{ margin: 0, color: "#d6d1c8", fontSize: "var(--text-sm)" }}>
              We&apos;ll keep you updated when your turn is approaching.
            </p>
            <div className="vita-track-metrics">
              <div>
                <span>CURRENTLY SERVING</span>
                <strong>{servingToken}</strong>
              </div>
              <div>
                <span>PEOPLE AHEAD</span>
                <strong>{String(aheadCount).padStart(2, "0")}</strong>
              </div>
              <div>
                <span>EST. WAIT TIME</span>
                <strong>~{estimatedMinutes} min</strong>
              </div>
              <div>
                <span>DEPARTMENT</span>
                <strong>{matchedApt?.department ?? "Cardiology"}</strong>
              </div>
              <div>
                <span>ASSIGNED DOCTOR</span>
                <strong>{matchedApt?.doctorName ?? "Dr. Elena Vance"}</strong>
              </div>
              <div>
                <span>APPOINTMENT</span>
                <strong>{matchedApt?.time ?? "10:30 AM"}</strong>
              </div>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Queue progression"
            description="Tokens move sequentially in strict priority order."
          />
          <CardBody>
            <div className="vita-progression-row" aria-label="Queue progression indicator">
              <span className="vita-progression-chip is-serving">{servingToken} · Serving</span>
              {nextList.slice(0, 3).map((code) => (
                <span key={code} className="vita-progression-step">
                  <ArrowRight size={14} aria-hidden="true" />
                  <span className="vita-progression-chip">{code}</span>
                </span>
              ))}
              <span className="vita-progression-step">
                <ArrowRight size={14} aria-hidden="true" />
                <span className="vita-progression-chip is-yours">YOUR TOKEN ({activeToken})</span>
              </span>
            </div>
          </CardBody>
        </Card>

        <section className="vita-editorial-strip" aria-hidden="true">
          <article className="vita-editorial-vignette">
            <div className="vita-editorial-vignette-copy">
              <h3>A Calm Wait</h3>
              <p>Emergency cases are always served first; aging promotes long waits fairly.</p>
            </div>
            <img src={SKETCHES.yogaMeditation} alt="" />
          </article>
          <article className="vita-editorial-vignette vita-editorial-vignette--dark">
            <div className="vita-editorial-vignette-copy">
              <h3>Privacy-Safe Tokens</h3>
              <p>Only anonymous ticket codes appear on public screens and tracking pages.</p>
            </div>
            <img src={SKETCHES.seatedReader} alt="" />
          </article>
        </section>

        <Card>
          <CardHeader
            title={
              <span className="row" style={{ gap: "var(--space-2)" }}>
                <Bell size={16} aria-hidden="true" /> Notification preferences
              </span>
            }
            description="Choose how you want to be alerted when your turn is next."
          />
          <CardBody className="row wrap" style={{ gap: "var(--space-6)" }}>
            <Switch
              id="notify-sms"
              label="SMS turn-approaching alert"
              checked={notifySms}
              onChange={setNotifySms}
            />
            <Switch
              id="notify-sound"
              label="Browser chime when called"
              checked={notifySound}
              onChange={setNotifySound}
            />
          </CardBody>
        </Card>
      </div>
    </PublicShell>
  );
}
