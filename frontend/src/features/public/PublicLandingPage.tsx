import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Star } from "lucide-react";

import { api } from "../../api/client";
import type { DemoAccount, DemoAccounts } from "../../api/types";
import { useAuth } from "../../auth/AuthProvider";
import { Button, Field, Modal, Select, TextInput } from "../../design/primitives";
import { homePathFor } from "../../lib/permissions";
import { PublicShell } from "../patient/PublicShell";
import { SPECIALISTS, type SpecialistProfile } from "./doctorTitles";
import { SKETCHES } from "./sketches";
import { SERVICES } from "./servicesCatalog";
import "./PublicLandingPage.css";

const REASONS = [
  { number: "01", title: "Experienced Professionals", copy: "Our team consists of highly qualified and experienced healthcare providers" },
  { number: "02", title: "Patient-Centered Care", copy: "We prioritize personalized treatment plans tailored to each individual" },
  { number: "03", title: "State-of-the-Art Facilities", copy: "Our clinic is equipped with the latest medical technology for top-quality care" },
  { number: "04", title: "Proven Results", copy: "Trust in our long-standing reputation for achieving positive health outcomes" },
];

const REVIEWS = [
  {
    author: "Jake Wilson, Patient",
    quote: "Excellent service and professional team at Vita Clinic. Highly recommend",
    rating: 5,
    tag: "#reviews",
  },
  {
    author: "Priya Nair, Patient",
    quote: "Clear wait updates made my morning checkup calm and predictable.",
    rating: 5,
    tag: "#cardiology",
  },
  {
    author: "David Okafor, Patient",
    quote: "The doctors took real time to listen and explained every next step.",
    rating: 5,
    tag: "#general-medicine",
  },
  {
    author: "Elena Morales, Patient",
    quote: "Booked online in minutes and walked straight in when my token showed.",
    rating: 5,
    tag: "#outpatient",
  },
  {
    author: "Hannah Chen, Patient",
    quote: "Kind nurses, spotless rooms, and thoughtful follow-up after my visit.",
    rating: 5,
    tag: "#reviews",
  },
];

/** Portraits come from doc-images/no_names, mirrored into public/images/specialists. */
const NO_NAMES_IMAGE_PREFIX = "/images/doctors/";
const SPECIALIST_IMAGE_PREFIX = "/images/specialists/";

function specialistPortrait(doctor: SpecialistProfile): string {
  return doctor.image?.replace(NO_NAMES_IMAGE_PREFIX, SPECIALIST_IMAGE_PREFIX) ?? "";
}

/** The marquee stops itself once the page has been idle (no input) this long. */
const MARQUEE_IDLE_MS = 5000;
const MARQUEE_ACTIVITY_EVENTS: Array<keyof WindowEventMap> = [
  "pointermove",
  "pointerdown",
  "keydown",
  "wheel",
  "touchstart",
  "scroll",
];

export function PublicLandingPage() {
  const [doctorDirectoryLoading, setDoctorDirectoryLoading] = useState(true);
  const [doctorDirectoryError, setDoctorDirectoryError] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingDone, setBookingDone] = useState(false);
  const [department, setDepartment] = useState("Cardiology Services");
  const [preferredTime, setPreferredTime] = useState("Morning");
  const [scrollPaused, setScrollPaused] = useState(false);
  const [searchParams] = useSearchParams();
  const [authMode, setAuthMode] = useState<"signin" | "signup" | null>(null);
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [demo, setDemo] = useState<DemoAccounts | null>(null);
  const [demoNotice, setDemoNotice] = useState("");
  const [fillFlash, setFillFlash] = useState(0);
  const { signIn, refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const zoomTimerRef = useRef<number | undefined>(undefined);
  const flashTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      window.clearTimeout(zoomTimerRef.current);
      window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const patient = searchParams.get("patient");
    if (patient === "signin") {
      setAuthError("");
      setAuthUsername("");
      setAuthPassword("");
      setAuthMode("signin");
    }
    if (searchParams.get("book") === "1") openBooking();
    if (patient === "signin" || searchParams.get("book") === "1") {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    api
      .doctorDirectory()
      .then(() => {
        if (active) setDoctorDirectoryLoading(false);
      })
      .catch(() => {
        if (active) setDoctorDirectoryError(true);
      })
      .finally(() => {
        if (active) setDoctorDirectoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    api
      .demoAccounts()
      .then((result) => {
        if (active) setDemo(result.enabled ? result : null);
      })
      .catch(() => {
        if (active) setDemo(null);
      });
    return () => {
      active = false;
    };
  }, []);

  // Idle-aware auto-scroll: the marquee pauses itself when the page is not
  // being interacted with (or the tab is hidden) and resumes on any input.
  useEffect(() => {
    let idleTimer: number | undefined;
    const goIdle = () => {
      window.clearTimeout(idleTimer);
      setScrollPaused(true);
    };
    const markActive = () => {
      setScrollPaused((paused) => (paused ? false : paused));
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => setScrollPaused(true), MARQUEE_IDLE_MS);
    };
    const onVisibilityChange = () => {
      if (document.hidden) goIdle();
      else markActive();
    };
    const onBlur = () => goIdle();
    const onFocus = () => {
      if (!document.hidden) markActive();
    };
    MARQUEE_ACTIVITY_EVENTS.forEach((event) =>
      window.addEventListener(event, markActive, { passive: true }),
    );
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    markActive();
    return () => {
      window.clearTimeout(idleTimer);
      MARQUEE_ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, markActive));
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const openBooking = () => {
    setBookingDone(false);
    setBookingOpen(true);
  };

  const scrollToAuthCard = (mode: "signin" | "signup") => {
    const card = document.getElementById("signin");
    if (!card) return;
    window.history.replaceState(null, "", "#signin");
    if (typeof card.scrollIntoView === "function") {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    card.classList.remove("is-zoomed");
    void card.offsetWidth;
    card.classList.add("is-zoomed");
    window.clearTimeout(zoomTimerRef.current);
    zoomTimerRef.current = window.setTimeout(() => card.classList.remove("is-zoomed"), 1400);
    card
      .querySelector<HTMLButtonElement>(`button[data-auth-action="${mode}"]`)
      ?.focus({ preventScroll: true });
  };

  const openAuth = (mode: "signin" | "signup") => {
    setAuthMode(mode);
    setAuthError("");
    setAuthUsername("");
    setAuthPassword("");
    setDemoNotice("");
  };

  const fillDemo = (account: DemoAccount) => {
    if (!demo) return;
    setAuthMode("signin");
    setAuthUsername(account.username);
    setAuthPassword(demo.password);
    setAuthError("");
    setDemoNotice(`${account.label} credentials filled. Press Sign In to continue.`);
    setFillFlash((count) => count + 1);
    window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFillFlash(0), 620);
  };

  const submitAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!authMode || authBusy) return;
    setAuthBusy(true);
    setAuthError("");
    const identifier = authUsername.trim();
    const credentials = identifier.includes("@")
      ? { email: identifier, password: authPassword }
      : { username: identifier, password: authPassword };
    try {
      const user =
        authMode === "signin"
          ? await signIn(credentials)
          : await api.createPatientAccount({
              username: identifier,
              password: authPassword,
            });
      if (authMode === "signup") await refresh();
      setAuthMode(null);
      const from = (location.state as { from?: string } | null)?.from;
      const target =
        from && from !== "/" && from !== "/welcome" && from !== "/login"
          ? from
          : homePathFor(user.role);
      navigate(target, { replace: true });
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Unable to sign in. Try again.");
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="vita-home">
      <PublicShell
        onSignIn={() => scrollToAuthCard("signin")}
        onSignUp={() => scrollToAuthCard("signup")}
      >
        <section className="vita-home-hero" aria-labelledby="vita-home-title">
          <div className="vita-home-copy">
            <h1 id="vita-home-title" aria-label="Your health — our priority.">
              Your Health
              <br />
              Our Priority
            </h1>
            <p className="vita-home-intro">
              Providing exceptional and personalized medical care to enhance your health and
              well-being
            </p>
            <div id="signin" className="vita-patient-card">
              <p className="vita-patient-eyebrow">New patient?</p>
              <h2>Sign in or sign up</h2>
              <p className="vita-patient-copy">
                Sign in with your username and password, or create an account here.
              </p>
              <div className="vita-patient-actions">
                <button type="button" data-auth-action="signin" onClick={() => openAuth("signin")}>
                  Sign In
                </button>
                <button type="button" data-auth-action="signup" onClick={() => openAuth("signup")}>
                  Create account
                </button>
              </div>
            </div>
          </div>

          <div className="vita-home-visual">
            <img
              src={SKETCHES.tulsiConsultation}
              alt=""
              aria-hidden="true"
              className="vita-home-image"
            />
          </div>
        </section>

        <section id="about-us" className="vita-why-wrap" aria-labelledby="vita-philosophy-title">
          <div className="vita-dark-band">
            <h2 id="vita-philosophy-title" className="vita-dark-title">
              Why Vita Clinic?
            </h2>
            <div className="vita-dark-grid">
              {REASONS.map((reason) => (
                <article key={reason.number} className="vita-dark-item">
                  <span className="vita-dark-num">{reason.number}</span>
                  <h3>{reason.title}</h3>
                  <p>{reason.copy}</p>
                </article>
              ))}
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

        <section id="specialists" className="vita-directory" aria-labelledby="vita-specialists-title">
          <div className="vita-services-head">
            <h2 id="vita-specialists-title" className="vita-serif vita-section-title">
              Our specialists
            </h2>
            <Link className="vita-link-muted" to="/all-specialists">
              View Specialists
            </Link>
          </div>
          {doctorDirectoryError ? (
            <p className="vita-home-directory-message" role="alert">
              Our specialist directory is temporarily unavailable. You can still browse care by
              department.
            </p>
          ) : doctorDirectoryLoading ? (
            <p className="vita-home-directory-message" role="status">
              Loading our specialist directory…
            </p>
          ) : (
            <div className="vita-specialist-marquee-wrap">
              <div
                className="vita-specialist-marquee"
                role="region"
                aria-label="Specialist directory auto-scroll"
              >
                <div
                  className={`vita-specialist-marquee-track${scrollPaused ? " is-paused" : ""}`}
                >
                  {[0, 1].map((copy) => (
                    <div
                      className="vita-specialist-marquee-group"
                      key={copy}
                      aria-hidden={copy === 1 ? "true" : undefined}
                    >
                      {SPECIALISTS.map((doctor) => (
                        <article
                          className="vita-marquee-card"
                          key={`${copy}-${doctor.id}`}
                          aria-hidden={copy === 1 ? true : undefined}
                        >
                          <img
                            src={specialistPortrait(doctor)}
                            alt=""
                            aria-hidden="true"
                            loading="lazy"
                            decoding="async"
                            className="vita-marquee-img"
                          />
                          <h3>{doctor.name}</h3>
                          <p className="vita-marquee-role">{doctor.title}</p>
                        </article>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        <section id="care" className="vita-services" aria-labelledby="vita-care-title">
          <div className="vita-services-head">
            <h2 id="vita-care-title" className="vita-serif vita-section-title">
              Our services
            </h2>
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
          <div className="vita-editorial-strip" aria-hidden="true">
            <article className="vita-editorial-vignette">
              <div className="vita-editorial-vignette-copy">
                <h3>Attentive Elder &amp; Family Care</h3>
                <p>Calm, unhurried consultations guided by priority triage for every generation.</p>
              </div>
              <img src={SKETCHES.elderCare} alt="" />
            </article>
            <article className="vita-editorial-vignette vita-editorial-vignette--dark">
              <div className="vita-editorial-vignette-copy">
                <h3>Prepared Remedies &amp; Diagnostics</h3>
                <p>Thoughtful outpatient procedures coordinated across every clinical room.</p>
              </div>
              <img src={SKETCHES.apothecaryVessels} alt="" />
            </article>
          </div>
        </section>

        <section id="reviews" className="vita-review" aria-labelledby="vita-review-title">
          <div className="vita-review-photo">
            <img src="/images/healthcare-team.jpg" alt="" aria-hidden="true" />
          </div>
          <div className="vita-review-copy">
            <div className="vita-review-seal" aria-hidden="true">
              <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.2">
                <path d="M32 8v48M32 18c-8-2-13-7-14-13 8 0 13 4 14 10 1-6 6-10 14-10-1 6-6 11-14 13M32 34c-7-2-11-6-12-11 7 0 11 4 12 9 1-5 5-9 12-9-1 5-5 9-12 11M32 48c-6-2-10-5-11-9 6 0 10 3 11 7 1-4 5-7 11-7-1 4-5 7-11 9" />
              </svg>
            </div>
            <div
              className="vita-review-marquee"
              role="region"
              aria-label="Patient reviews auto-scroll"
            >
              <div
                className={`vita-review-marquee-track${scrollPaused ? " is-paused" : ""}`}
              >
                {[...REVIEWS, REVIEWS[0]].map((review, index) => {
                  const isClone = index === REVIEWS.length;
                  return (
                    <article
                      key={isClone ? `${review.author}-clone` : review.author}
                      className="vita-review-slide"
                      aria-hidden={isClone ? "true" : undefined}
                    >
                      <p className="vita-review-author">{review.author}</p>
                      <div className="vita-review-rating" aria-label="Five star care team">
                        {Array.from({ length: review.rating }, (_, starIndex) => (
                          <Star key={starIndex} size={13} fill="currentColor" aria-hidden="true" />
                        ))}
                      </div>
                      {index === 0 ? (
                        <h2
                          id="vita-review-title"
                          className="vita-review-quote"
                          aria-label="A thoughtful team, here for every step."
                        >
                          {review.quote}
                        </h2>
                      ) : (
                        <p className="vita-review-quote">{review.quote}</p>
                      )}
                      <p className="vita-review-tag">{review.tag}</p>
                    </article>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <Modal
          open={authMode !== null}
          onClose={() => setAuthMode(null)}
          title={authMode === "signup" ? "Create your account" : "Sign In"}
          className={`vita-auth-modal vita-auth-modal--${
            authMode === "signup" ? "signup" : "signin"
          }`}
          footer={
            <button
              type="button"
              className="vita-auth-switch"
              onClick={() => openAuth(authMode === "signup" ? "signin" : "signup")}
            >
              {authMode === "signup"
                ? "Already registered? Sign in"
                : "New here? Create an account"}
            </button>
          }
        >
          <>
            <form
              className={`vita-auth-form${fillFlash > 0 ? " is-fill-flash" : ""}`}
              onSubmit={submitAuth}
            >
              <Field label="Username" htmlFor="auth-username">
              <TextInput
                id="auth-username"
                autoComplete="username"
                value={authUsername}
                onChange={(event) => setAuthUsername(event.target.value)}
                required
              />
            </Field>
            <Field label="Password" htmlFor="auth-password">
              <TextInput
                id="auth-password"
                type="password"
                autoComplete={authMode === "signup" ? "new-password" : "current-password"}
                value={authPassword}
                onChange={(event) => setAuthPassword(event.target.value)}
                minLength={8}
                required
              />
            </Field>
            {authError ? (
              <p className="field-error" role="alert">
                {authError}
              </p>
            ) : null}
            <Button type="submit" variant="primary" loading={authBusy}>
              {authMode === "signup" ? "Create account" : "Sign In"}
            </Button>
            </form>
            {authMode === "signin" && demo ? (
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
                  key={demoNotice || "empty"}
                  className={`login-demo-status${demoNotice ? " is-pop" : ""}`}
                  role="status"
                  aria-live="polite"
                >
                  {demoNotice}
                </p>
              </div>
            ) : null}
          </>
        </Modal>

        <Modal
          open={bookingOpen}
          onClose={() => setBookingOpen(false)}
          title="Book a consultation"
          description="Choose a department and preferred time. This demo does not collect personal details."
          footer={
            <>
              <Button variant="ghost" onClick={() => setBookingOpen(false)}>
                Close
              </Button>
              {bookingDone ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    setBookingDone(false);
                    setBookingOpen(false);
                  }}
                >
                  Done
                </Button>
              ) : (
                <Button variant="primary" onClick={() => setBookingDone(true)}>
                  Confirm request
                </Button>
              )}
            </>
          }
        >
          {bookingDone ? (
            <p className="vita-booking-confirmation" role="status">
              Your demo request for {department} ({preferredTime}) is noted. Our reception team will
              confirm the visit on arrival.
            </p>
          ) : (
            <div className="vita-booking-fields">
              <Field label="Department" htmlFor="booking-department">
                <Select
                  id="booking-department"
                  value={department}
                  onChange={(event) => setDepartment(event.target.value)}
                >
                  {SERVICES.map((service) => (
                    <option key={service.title} value={service.title}>
                      {service.title}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Preferred time" htmlFor="booking-time">
                <Select
                  id="booking-time"
                  value={preferredTime}
                  onChange={(event) => setPreferredTime(event.target.value)}
                >
                  <option>Morning</option>
                  <option>Afternoon</option>
                  <option>Evening</option>
                </Select>
              </Field>
            </div>
          )}
        </Modal>
      </PublicShell>
    </div>
  );
}
