import { Link } from "react-router-dom";

import { PublicShell } from "../patient/PublicShell";
import { SERVICES } from "./servicesCatalog";
import { SKETCHES } from "./sketches";
import "./PublicInfoPages.css";

export function ServicesPage() {
  return (
    <div className="vita-home vita-info-page">
      <PublicShell>
        <section className="vita-info-hero" aria-labelledby="services-page-title">
          <div className="vita-info-copy">
            <p className="vita-home-eyebrow">Vita Clinic care</p>
            <h1 id="services-page-title">Our services</h1>
            <p>
              Clear, considered care across the specialties our patients visit us for most often.
              Every department is supported by anonymous ticket tracking and a dedicated clinician.
            </p>
            <Link className="vita-info-pill" to="/patient/book-appointment">
              Book a visit
            </Link>
          </div>
          <div className="vita-info-visual" aria-hidden="true">
            <img src={SKETCHES.herbalMortarPestle} alt="" />
          </div>
        </section>

        <section className="vita-info-grid" aria-label="All services">
          {SERVICES.map((service) => (
            <article key={service.title} className="vita-info-card">
              <img src={service.image} alt="" aria-hidden="true" />
              <h2>{service.title}</h2>
              <p>{service.copy}</p>
            </article>
          ))}
        </section>

        <section className="vita-editorial-strip" aria-hidden="true">
          <article className="vita-editorial-vignette">
            <div className="vita-editorial-vignette-copy">
              <h3>Restorative Therapies</h3>
              <p>Supportive recovery care built around individual pace and comfort.</p>
            </div>
            <img src={SKETCHES.footOilTherapy} alt="" />
          </article>
          <article className="vita-editorial-vignette vita-editorial-vignette--dark">
            <div className="vita-editorial-vignette-copy">
              <h3>Tailored Formulations</h3>
              <p>Coordinated pharmacy and follow-up guidance after every consultation.</p>
            </div>
            <img src={SKETCHES.womanPouringElixir} alt="" />
          </article>
        </section>
      </PublicShell>
    </div>
  );
}
