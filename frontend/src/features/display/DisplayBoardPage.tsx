import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { api } from "../../api/client";
import { snapshotDoctor, snapshotTicket, type Snapshot } from "../../api/types";
import { SKETCHES } from "../public/sketches";

const HOSPITAL_NAME = import.meta.env.VITE_APP_NAME || "Vita HealthCare";

export function DisplayBoardPage() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [clock, setClock] = useState(() => new Date().toLocaleTimeString());

  useEffect(() => {
    const load = () => {
      api
        .snapshot()
        .then((data) => setSnapshot(data))
        .catch(() => {});
    };
    load();
    const poll = window.setInterval(load, 3000);
    const tick = window.setInterval(() => setClock(new Date().toLocaleTimeString()), 1000);

    let source: EventSource | null = null;
    if (typeof window.EventSource !== "undefined") {
      source = new EventSource("/api/stream");
      source.onmessage = () => load();
    }

    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
      source?.close();
    };
  }, []);

  const serving = snapshot?.now_serving ?? [];
  const nextUp = snapshot?.next ?? [];

  return (
    <div className="vita-display-board" data-theme="admin">
      <header
        className="vita-info-hero vita-info-hero--compact"
        style={{ paddingInline: "clamp(20px, 3vw, 40px)", borderRadius: 22, alignItems: "flex-end" }}
      >
        <div className="vita-info-copy">
          <p className="eyebrow">Public Display Board</p>
          <h1 style={{ fontSize: "clamp(2rem, 3.8vw, 3.2rem)" }}>{HOSPITAL_NAME}</h1>
          <p>Hospital queue management system · Live waiting room status</p>
        </div>
        <div
          className="vita-info-visual"
          style={{ alignItems: "flex-end", justifyContent: "flex-end", gap: 28, flexWrap: "wrap" }}
        >
          <div
            className="mono"
            style={{
              fontSize: "clamp(1.35rem, 2.4vw, 2rem)",
              fontWeight: 700,
              color: "#18181b",
              paddingBottom: 24,
            }}
          >
            {clock}
          </div>
          <img
            src={SKETCHES.yogaMeditation}
            alt=""
            aria-hidden="true"
            style={{
              width: "clamp(210px, 24vw, 340px)",
              height: "clamp(210px, 24vw, 340px)",
              objectFit: "contain",
              objectPosition: "bottom right",
              mixBlendMode: "multiply",
            }}
          />
        </div>
      </header>

      <main className="vita-display-grid">
        <section className="vita-charcoal-card vita-display-panel" aria-label="Now serving">
          <span className="vita-dark-num">NOW SERVING</span>
          {serving.length === 0 ? (
            <div className="vita-token-giant">—</div>
          ) : (
            <div className="stack" style={{ gap: "var(--space-4)" }}>
              {serving.map((item) => (
                <div key={`${snapshotDoctor(item)}-${snapshotTicket(item)}`} className="vita-display-serving-row">
                  <span className="vita-token-giant">{snapshotTicket(item)}</span>
                  <span className="vita-display-counter">{snapshotDoctor(item)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="vita-display-next-panel" aria-label="Up next">
          <span className="eyebrow">UP NEXT</span>
          {nextUp.length === 0 ? (
            <p className="muted" style={{ fontSize: "1.25rem" }}>
              Waiting room is currently clear.
            </p>
          ) : (
            <ol className="vita-display-next-list">
              {nextUp.slice(0, 6).map((entry, index) => (
                <li key={snapshotTicket(entry) + index} className="vita-display-next-item mono">
                  {snapshotTicket(entry)}
                </li>
              ))}
            </ol>
          )}
        </section>
      </main>

      <footer className="app-shell-footer" style={{ paddingInline: 0 }}>
        <div className="app-shell-footer-brand">
          <span className="app-shell-footer-name" style={{ fontSize: "1.5rem" }}>
            {HOSPITAL_NAME}
          </span>
          <span>
            Please listen for your ticket code. Only anonymous ticket codes are displayed for patient
            privacy.
          </span>
        </div>
        <div className="app-shell-footer-links">
          <Link to="/">Welcome</Link>
          <Link to="/patient/track-queue">Track Queue</Link>
        </div>
      </footer>
    </div>
  );
}
