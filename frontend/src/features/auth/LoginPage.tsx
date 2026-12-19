import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { LogIn, Search, ShieldCheck, Star } from "lucide-react";

import { ApiError, api } from "../../api/client";
import type { DemoAccount, DemoAccounts, DoctorDirectoryRow } from "../../api/types";
import { useAuth } from "../../auth/AuthProvider";
import { Badge, Banner, Button, Field, ProfileAvatar, TextInput } from "../../design/primitives";
import { homePathFor } from "../../lib/permissions";
import { PublicShell } from "../patient/PublicShell";
import { SERVICES } from "../public/servicesCatalog";
import { SKETCHES } from "../public/sketches";

const HOSPITAL_NAME = import.meta.env.VITE_APP_NAME || "Vita Healthcare";

const FALLBACK_DIRECTORY: DoctorDirectoryRow[] = [
  {
    id: 1,
    name: "Dr. Elena Vance",
    display_name: "Dr. Elena Vance",
    designation: "Chief Cardiologist",
    department: "Cardiology",
    avatar_url: "/avatars/dr-elena.svg",
    experience_years: 14,
    bio: "Medical degree with residency in internal medicine and fellowship in acute cardiology triage.",
    is_active: true,
    is_busy: false,
  },
  {
    id: 2,
    name: "Dr. Marcus Thorne",
    display_name: "Dr. Marcus Thorne",
    designation: "Senior Emergency Physician",
    department: "Emergency Medicine",
    avatar_url: "/avatars/dr-marcus.svg",
    experience_years: 11,
    bio: "Directs rapid emergency intake, trauma stabilization, and priority room inheritance.",
    is_active: true,
    is_busy: false,
  },
  {
    id: 3,
    name: "Dr. Priya Nair",
    display_name: "Dr. Priya Nair",
    designation: "Consultant Pulmonologist",
    department: "Pulmonology",
    avatar_url: "/avatars/dr-priya.svg",
    experience_years: 10,
    bio: "Specializes in acute respiratory distress, COPD care, and airway management.",
    is_active: true,
    is_busy: false,
  },
  {
    id: 4,
    name: "Dr. Julian Reyes",
    display_name: "Dr. Julian Reyes",
    designation: "Ophthalmology Specialist",
    department: "Ophthalmology",
    avatar_url: "/avatars/dr-julian.svg",
    experience_years: 9,
    bio: "Provides urgent ocular trauma evaluation and comprehensive vision diagnostics.",
    is_active: true,
    is_busy: false,
  },
  {
    id: 5,
    name: "Dr. Sophia Chen",
    display_name: "Dr. Sophia Chen",
    designation: "Wound Care & Dressing Lead",
    department: "Dressing & Procedures",
    avatar_url: "/avatars/dr-sophia.svg",
    experience_years: 8,
    bio: "Manages surgical dressings, laceration repair, and minor outpatient procedures.",
    is_active: true,
    is_busy: false,
  },
  {
    id: 6,
    name: "Dr. David Okafor",
    display_name: "Dr. David Okafor",
    designation: "Preventive & Immunization Lead",
    department: "Vaccination & Preventive",
    avatar_url: "/avatars/dr-david.svg",
    experience_years: 12,
    bio: "Oversees adult and pediatric vaccination clinics and routine wellness screening.",
    is_active: true,
    is_busy: false,
  },
  {
    id: 7,
    name: "Dr. Clara Lindqvist",
    display_name: "Dr. Clara Lindqvist",
    designation: "Internal Medicine Physician",
    department: "General Medicine",
    avatar_url: "/avatars/dr-clara.svg",
    experience_years: 13,
    bio: "Handles complex multi-system diagnostics, febrile illness, and chronic care.",
    is_active: true,
    is_busy: false,
  },
  {
    id: 8,
    name: "Dr. Arjun Mehta",
    display_name: "Dr. Arjun Mehta",
    designation: "Dental & Oral Surgeon",
    department: "Dentistry",
    avatar_url: "/avatars/dr-arjun.svg",
    experience_years: 9,
    bio: "Treats acute dental pain, oral infections, and maxillofacial emergencies.",
    is_active: true,
    is_busy: false,
  },
];

export function LoginPage() {
  const { status, user, signIn, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fillFlash, setFillFlash] = useState(0);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState<DemoAccounts | null>(null);
  const [directory, setDirectory] = useState<DoctorDirectoryRow[]>(FALLBACK_DIRECTORY);
  const [spotlightId, setSpotlightId] = useState<number>(1);
  const [dirSearch, setDirSearch] = useState("");
  const [dirDepartment, setDirDepartment] = useState("All");

  const googleEnabled = import.meta.env.VITE_AUTH_MODE === "supabase";

  useEffect(() => {
    let cancelled = false;
    api
      .demoAccounts()
      .then((result) => {
        if (!cancelled) setDemo(result.enabled ? result : null);
      })
      .catch(() => {
        if (!cancelled) setDemo(null);
      });
    api
      .doctorDirectory()
      .then((items) => {
        if (!cancelled && Array.isArray(items) && items.length > 0) {
          setDirectory(items);
          setSpotlightId(items[0].id);
        }
      })
      .catch(() => {
        // Keep fallback specialist roster offline.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const departments = useMemo(() => {
    const unique = Array.from(new Set(directory.map((d) => d.department)));
    return ["All", ...unique];
  }, [directory]);

  const filteredDirectory = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return directory.filter((doc) => {
      if (dirDepartment !== "All" && doc.department !== dirDepartment) return false;
      if (!q) return true;
      return (
        doc.display_name.toLowerCase().includes(q) ||
        doc.designation.toLowerCase().includes(q) ||
        doc.department.toLowerCase().includes(q)
      );
    });
  }, [directory, dirDepartment, dirSearch]);

  const spotlightDoctor = useMemo(
    () => directory.find((doc) => doc.id === spotlightId) ?? directory[0] ?? FALLBACK_DIRECTORY[0],
    [directory, spotlightId],
  );

  if (status === "authenticated" && user) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== "/login" ? from : homePathFor(user.role)} replace />;
  }

  const fillDemo = (account: DemoAccount) => {
    if (!demo) return;
    setIdentifier(account.username);
    setPassword(demo.password);
    setError(null);
    setNotice(`${account.label} credentials filled. Press Sign in to continue.`);
    setFillFlash((count) => count + 1);
    window.setTimeout(() => setFillFlash(0), 620);
    document.getElementById("login-submit")?.focus();
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const isEmail = identifier.includes("@");
      const me = await signIn({
        password,
        ...(isEmail ? { email: identifier.trim() } : { username: identifier.trim() }),
      });
      navigate(homePathFor(me.role), { replace: true });
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 401
          ? "Those details do not match an active account."
          : failure instanceof Error
            ? failure.message
            : "Sign-in failed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <PublicShell>
      {/* Hero + Integrated Staff Sign-In matching the welcome page */}
      <section className="vita-home-hero" aria-label="Clinic overview and staff sign in">
        <div className="vita-home-copy">
          <p className="vita-patient-eyebrow">{HOSPITAL_NAME} · hospital queue management system</p>
          <h1 id="login-hero-title">
            Your Health
            <br />
            Our Priority
          </h1>
          <p className="vita-home-intro">
            Providing exceptional and personalized medical care with priority-ordered triage,
            live room allocation, and anonymous ticket tracking.
          </p>

          <div id="priority-rules" className="vita-priority-strip" aria-label="Queue priority order">
            <span className="vita-priority-chip">
              <span className="legend-dot legend-dot--1" aria-hidden="true" />
              Emergency · Always first
            </span>
            <span className="vita-priority-chip">
              <span className="legend-dot legend-dot--2" aria-hidden="true" />
              Urgent · Second
            </span>
            <span className="vita-priority-chip">
              <span className="legend-dot legend-dot--3" aria-hidden="true" />
              Routine · FIFO
            </span>
          </div>

          <div className="vita-home-visual" aria-hidden="true" style={{ width: "100%", marginLeft: 0, justifyContent: "flex-start", padding: 0 }}>
            <img
              src={SKETCHES.tulsiConsultation}
              alt=""
              className="vita-home-image"
              style={{ maxHeight: "clamp(340px, 40vw, 520px)", objectPosition: "left bottom" }}
            />
          </div>
        </div>

        <div id="staff-access" className="vita-hero-panel" style={{ alignItems: "center", padding: "clamp(28px, 4vw, 48px) clamp(16px, 2vw, 32px)" }}>
          <div className="login-card vita-login-card">
            <div className="stack" style={{ gap: "var(--space-1)" }}>
              <p className="eyebrow">Staff access</p>
              <h2 className="login-title vita-serif">Sign in</h2>
              <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
                For reception, doctors, and clinic managers.
              </p>
            </div>

            {sessionExpired && !error ? (
              <Banner tone="warning">
                Your session expired or was signed out. Sign in again to continue.
              </Banner>
            ) : null}
            {error ? <Banner tone="error">{error}</Banner> : null}

            <form
              className={`stack${fillFlash > 0 ? " is-fill-flash" : ""}`}
              onSubmit={onSubmit}
              noValidate
            >
              <Field label="Email or username" htmlFor="login-identifier">
                <TextInput
                  id="login-identifier"
                  name="identifier"
                  autoComplete="username"
                  autoFocus
                  required
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  placeholder="you@hospital.example"
                />
              </Field>
              <Field label="Password" htmlFor="login-password">
                <TextInput
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                />
              </Field>
              <Button
                id="login-submit"
                type="submit"
                variant="primary"
                block
                loading={busy}
                leadingIcon={<LogIn size={16} />}
              >
                Sign in
              </Button>
            </form>

            {demo ? (
              <div className="login-demo" aria-label="Demo accounts">
                <div className="login-demo-head">
                  <span className="eyebrow">Demo accounts</span>
                  <span className="login-demo-note">Click a role to fill the form</span>
                </div>
                <div className="login-demo-grid">
                  {demo.accounts.map((account) => (
                    <button
                      key={account.username}
                      type="button"
                      className="login-demo-chip"
                      onClick={() => fillDemo(account)}
                      title={account.description}
                      aria-label={`Fill ${account.label} demo sign-in`}
                    >
                      <span className="login-demo-role">{account.label}</span>
                      <span className="login-demo-user">{account.username}</span>
                    </button>
                  ))}
                </div>
                <p
                  key={notice || "empty"}
                  className={`login-demo-status${notice ? " is-pop" : ""}`}
                  role="status"
                  aria-live="polite"
                >
                  {notice ?? ""}
                </p>
              </div>
            ) : null}

            {googleEnabled ? (
              <>
                <div className="login-divider" role="separator">
                  <span>or</span>
                </div>
                <a className="btn btn-outline btn-block" href="/api/auth/oauth/start">
                  Continue with Google
                </a>
              </>
            ) : null}

            <p className="login-hint">
              <ShieldCheck size={13} aria-hidden="true" style={{ verticalAlign: "text-bottom" }} />{" "}
              Ticket codes only. No patient names, phone numbers, or IDs are stored.
            </p>
          </div>
        </div>
      </section>

      {/* Dark Charcoal Feature Band with Overlapping Indian Historical Sketch Collage */}
      <section id="why-clinic" className="vita-why-wrap" aria-label="Why choose our clinic">
        <div className="vita-dark-band">
          <h2 className="vita-dark-title">Why {HOSPITAL_NAME}?</h2>
          <div className="vita-dark-grid">
            <article className="vita-dark-item">
              <span className="vita-dark-num">01</span>
              <h3>Experienced Professionals</h3>
              <p>
                Our team consists of highly qualified specialists across cardiology, emergency
                medicine, pulmonology, ophthalmology, and preventive care.
              </p>
            </article>
            <article className="vita-dark-item">
              <span className="vita-dark-num">03</span>
              <h3>State-of-the-Art Facilities</h3>
              <p>
                Real-time 3D clinic floor monitoring and automated patient simulation keep room
                allocation balanced and transparent.
              </p>
            </article>
            <article className="vita-dark-item">
              <span className="vita-dark-num">02</span>
              <h3>Patient-Centered Care</h3>
              <p>
                Strict priority ordering ensures emergency cases inherit immediate rooms while
                aging promotes long-waiting routine visits.
              </p>
            </article>
            <article className="vita-dark-item">
              <span className="vita-dark-num">04</span>
              <h3>Proven Results</h3>
              <p>
                Trust in our privacy-safe ticket codes, immutable audit trail, and live wait-time
                analytics for predictable clinic throughput.
              </p>
            </article>
          </div>
          <div className="vita-why-collage" aria-hidden="true">
            <div className="vita-why-collage-card vita-why-collage-card--left">
              <img src={SKETCHES.botanicalGathering} alt="" />
            </div>
            <div className="vita-why-collage-card vita-why-collage-card--center">
              <img src={SKETCHES.nadiPariksha} alt="" />
            </div>
            <div className="vita-why-collage-card vita-why-collage-card--right">
              <img src={SKETCHES.familyWellness} alt="" />
            </div>
          </div>
        </div>
      </section>

      {/* Specialist Spotlight + Full Directory */}
      <section id="specialists" className="vita-directory" aria-label="Healthcare professional directory">
        <div className="vita-services-head">
          <h2 className="vita-serif vita-section-title">Our specialists</h2>
          <a className="vita-link-muted" href="#directory-grid">
            View all specialists
          </a>
        </div>

        <div className="vita-spotlight">
          <div className="vita-spotlight-frame">
            <div className="vita-spotlight-backing" aria-hidden="true" />
            <div className="vita-spotlight-portrait">
              <ProfileAvatar
                src={spotlightDoctor.avatar_url}
                name={spotlightDoctor.display_name}
                size={180}
              />
            </div>
          </div>
          <div className="vita-spotlight-copy">
            <h3 className="vita-serif vita-spotlight-name">{spotlightDoctor.display_name}</h3>
            <p className="vita-spotlight-role">
              {spotlightDoctor.designation} · {spotlightDoctor.department}
            </p>
            <p className="vita-spotlight-bio">{spotlightDoctor.bio}</p>
            <div className="vita-spotlight-meta">
              <Badge
                tone={
                  !spotlightDoctor.is_active
                    ? "neutral"
                    : spotlightDoctor.is_busy
                      ? "warning"
                      : "success"
                }
              >
                {!spotlightDoctor.is_active
                  ? "Off duty"
                  : spotlightDoctor.is_busy
                    ? "In consultation"
                    : "Available"}
              </Badge>
              <span className="muted" style={{ fontSize: "var(--text-xs)" }}>
                {spotlightDoctor.experience_years} years of clinical experience · Room #
                {spotlightDoctor.id}
              </span>
            </div>
          </div>
        </div>

        <div id="directory-grid" className="vita-directory-head">
          <div className="vita-filter-pills" role="group" aria-label="Filter by department">
            {departments.map((dept) => (
              <button
                key={dept}
                type="button"
                className={`vita-filter-pill ${dirDepartment === dept ? "is-active" : ""}`}
                onClick={() => setDirDepartment(dept)}
              >
                {dept}
              </button>
            ))}
          </div>
          <div className="vita-directory-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={dirSearch}
              onChange={(event) => setDirSearch(event.target.value)}
              placeholder="Search doctor, designation, or department…"
              aria-label="Search specialists"
            />
          </div>
        </div>

        <div className="vita-directory-grid">
          {filteredDirectory.map((doc) => (
            <article
              key={doc.id}
              className={`vita-doctor-card ${spotlightDoctor.id === doc.id ? "is-selected" : ""}`}
              onClick={() => setSpotlightId(doc.id)}
            >
              <div className="vita-doctor-top">
                <ProfileAvatar src={doc.avatar_url} name={doc.display_name} size={60} />
                <div className="vita-doctor-meta">
                  <span className="vita-doctor-dept">{doc.department}</span>
                  <h3>{doc.display_name}</h3>
                  <p className="vita-doctor-role">{doc.designation}</p>
                </div>
              </div>
              <p className="vita-doctor-bio">{doc.bio}</p>
              <div className="vita-doctor-foot">
                <span className="muted" style={{ fontSize: "var(--text-xs)" }}>
                  {doc.experience_years} yrs · Room #{doc.id}
                </span>
                <Badge tone={!doc.is_active ? "neutral" : doc.is_busy ? "warning" : "success"}>
                  {!doc.is_active ? "Off duty" : doc.is_busy ? "In consultation" : "Available"}
                </Badge>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Services Grid matching the welcome page */}
      <section id="services" className="vita-services" aria-label="Our services">
        <div className="vita-services-head">
          <h2 className="vita-serif vita-section-title">Our services</h2>
          <a className="vita-link-muted" href="#specialists">
            View all services
          </a>
        </div>
        <div className="vita-services-grid">
          {SERVICES.map((service) => (
            <article key={service.title} className="vita-service-card">
              <img src={service.image} alt="" aria-hidden="true" className="vita-service-image" />
              <h3>{service.title}</h3>
              <p>{service.copy}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Split Testimonial Card matching the welcome page */}
      <section id="reviews" className="vita-review" aria-label="Patient review">
        <div className="vita-review-photo">
          <img src="/images/healthcare-team.jpg" alt="" aria-hidden="true" />
        </div>
        <div className="vita-review-copy">
          <div className="vita-review-seal" aria-hidden="true">
            <img src={SKETCHES.vaidyaProfileBust} alt="" style={{ width: 132, height: 132, objectFit: "contain", mixBlendMode: "multiply" }} />
          </div>
          <div className="vita-review-slide">
            <p className="vita-review-author">Jake Wilson, Patient</p>
            <div className="vita-review-rating" aria-label="5 out of 5 stars">
              {[0, 1, 2, 3, 4].map((idx) => (
                <Star key={idx} size={13} fill="currentColor" aria-hidden="true" />
              ))}
            </div>
            <blockquote className="vita-review-quote">
              Excellent service and professional team at {HOSPITAL_NAME}. Highly recommend
            </blockquote>
            <p className="vita-review-tag">#reviews</p>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}
