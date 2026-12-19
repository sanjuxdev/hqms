import { Link } from "react-router-dom";

import { PublicShell } from "../features/patient/PublicShell";
import { SKETCHES } from "../features/public/sketches";

export function NotFoundPage() {
  return (
    <div className="vita-home vita-info-page">
      <PublicShell>
        <section className="vita-info-hero" aria-labelledby="not-found-title">
          <div className="vita-info-copy">
            <p className="vita-home-eyebrow">Vita HealthCare · 404</p>
            <h1 id="not-found-title">Page not found</h1>
            <p>
              The screen you asked for does not exist. Start from the welcome page or return to
              the operations dashboard.
            </p>
            <div className="row wrap" style={{ gap: "12px" }}>
              <Link className="vita-info-pill" to="/">
                Back to welcome
              </Link>
              <Link className="btn btn-outline btn-sm" to="/admin/dashboard">
                Staff dashboard
              </Link>
            </div>
          </div>
          <div className="vita-info-visual" aria-hidden="true">
            <img src={SKETCHES.seatedReader} alt="" />
          </div>
        </section>
      </PublicShell>
    </div>
  );
}
