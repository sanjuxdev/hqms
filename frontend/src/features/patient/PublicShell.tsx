import { useState, type MouseEvent, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import {
  FacebookIcon,
  InstagramIcon,
  LinkedinIcon,
  XIcon,
} from "../public/SocialIcons";
import { BackToTopButton } from "../../design/primitives/BackToTopButton";
import { SKETCHES } from "../public/sketches";

interface PublicShellProps {
  children: ReactNode;
  /** Open the welcome page's inline sign-in form instead of navigating away. */
  onSignIn?: () => void;
  /** Open the welcome page's inline create-account form instead of navigating away. */
  onSignUp?: () => void;
}

export function PublicShell({ children, onSignIn, onSignUp }: PublicShellProps) {
  const location = useLocation();
  const isSpecialists = location.pathname === "/all-specialists";
  const isLanding = location.pathname === "/" || location.pathname === "/welcome";
  const isPatientArea = location.pathname.startsWith("/patient/");
  const isBookingPage = location.pathname === "/patient/book-appointment";
  const [menuOpen, setMenuOpen] = useState(false);

  const openInlineAuth =
    (open: (() => void) | undefined) => (event: MouseEvent<HTMLAnchorElement>) => {
      if (!open) return;
      event.preventDefault();
      open();
    };

  const smoothAnchor = (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    setMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.history.replaceState(null, "", `#${id}`);
  };

  return (
    <div className="vita-page vita-home" data-theme="admin">
      <header className="vita-nav vita-nav--landing">
        <Link to="/" className="vita-nav-brand" style={{ textDecoration: "none" }}>
          <span className="vita-wordmark vita-wordmark--clinic">Vita HealthCare</span>
        </Link>

        <nav className="vita-nav-links vita-nav-links--landing" aria-label="Public navigation">
          {isLanding ? (
            <>
              <a href="#about-us" onClick={smoothAnchor("about-us")}>
                About Us
              </a>
              <a href="#care" onClick={smoothAnchor("care")}>
                Services
              </a>
              <a
                href="#specialists"
                aria-label="Our specialists"
                onClick={smoothAnchor("specialists")}
              >
                Specialists
              </a>
              <a href="#reviews" onClick={smoothAnchor("reviews")}>
                Reviews
              </a>
              <Link to="/patient/book-appointment">Book a visit</Link>
            </>
          ) : (
            <>
              <Link to="/">Home</Link>
              {!isSpecialists ? (
                <>
                  <Link to="/services">Services</Link>
                  <Link to="/all-specialists">Specialists</Link>
                  <Link to="/patient/dashboard">Patient Portal</Link>
                  <Link to="/patient/track-queue">Track Queue</Link>
                  <Link to="/display">Display Board</Link>
                </>
              ) : (
                <>
                  <Link to="/services">Services</Link>
                  <Link to="/display">Display Board</Link>
                </>
              )}
            </>
          )}
        </nav>

        <div className="vita-nav-account">
          {isLanding ? (
            <>
              <a href="#signin" className="vita-nav-signin" onClick={openInlineAuth(onSignIn)}>
                Sign in
              </a>
              <a href="#signin" className="vita-nav-signup" onClick={openInlineAuth(onSignUp)}>
                Sign up
              </a>
            </>
          ) : isPatientArea ? (
            <>
              <Link
                to={isBookingPage ? "/patient/dashboard" : "/patient/book-appointment"}
                className="vita-nav-signin"
              >
                {isBookingPage ? "Dashboard" : "Book a visit"}
              </Link>
              <Link to="/patient/track-queue" className="vita-nav-signup">
                Track queue
              </Link>
            </>
          ) : (
            <>
              <Link to="/welcome?patient=signin" className="vita-nav-signin">
                Sign in
              </Link>
              <Link to="/login" className="vita-nav-signup">
                Staff login
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="vita-nav-menu"
          aria-label="Menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span aria-hidden="true" />
          <span aria-hidden="true" />
        </button>
      </header>

      {menuOpen ? (
        <nav id="landing-menu" className="vita-nav-menu-panel" aria-label="Mobile navigation">
          {isLanding ? (
            <>
              <a href="#about-us" onClick={smoothAnchor("about-us")}>
                About Us
              </a>
              <a href="#care" onClick={smoothAnchor("care")}>
                Services
              </a>
              <a href="#specialists" onClick={smoothAnchor("specialists")}>
                Specialists
              </a>
              <a href="#reviews" onClick={smoothAnchor("reviews")}>
                Reviews
              </a>
            </>
          ) : (
            <>
              <Link to="/" onClick={() => setMenuOpen(false)}>
                Welcome Home
              </Link>
              <Link to="/services" onClick={() => setMenuOpen(false)}>
                Services
              </Link>
              <Link to="/all-specialists" onClick={() => setMenuOpen(false)}>
                Specialists
              </Link>
              <Link to="/patient/dashboard" onClick={() => setMenuOpen(false)}>
                Patient Portal
              </Link>
              <Link to="/patient/track-queue" onClick={() => setMenuOpen(false)}>
                Track Queue
              </Link>
              <Link to="/display" onClick={() => setMenuOpen(false)}>
                Display Board
              </Link>
              {!isPatientArea ? (
                <Link to="/login" onClick={() => setMenuOpen(false)}>
                  Staff Login
                </Link>
              ) : null}
            </>
          )}
          <Link to="/patient/book-appointment" onClick={() => setMenuOpen(false)}>
            Book a consultation
          </Link>
        </nav>
      ) : null}

      <main id="main" className="vita-main">
        {children}
      </main>

      <footer className="vita-footer-shell">
        <div className="vita-footer-cols">
          <div className="vita-footer-col">
            <h4>General</h4>
            <Link to="/">Home</Link>
            {isLanding ? (
              <>
                <a href="#about-us">About us</a>
                <a href="#care">Services</a>
                <a href="#reviews">Testimonials</a>
              </>
            ) : (
              <>
                <Link to="/services">Services</Link>
                <Link to="/patient/dashboard">Patient Dashboard</Link>
                <Link to="/patient/book-appointment">Book Appointment</Link>
              </>
            )}
          </div>
          <div className="vita-footer-col">
            <h4>About</h4>
            {isLanding ? (
              <a href="#about-us">About us</a>
            ) : (
              <Link to="/welcome#about-us">About us</Link>
            )}
            <Link to="/all-specialists">Our specialists</Link>
            {isLanding ? <a href="#care">Patient care</a> : <Link to="/services">Patient care</Link>}
            <Link to="/design">Design system</Link>
          </div>
          <div className="vita-footer-col">
            <h4>Resources</h4>
            <Link to="/patient/track-queue">Track your queue</Link>
            <Link to="/patient/book-appointment">Book a visit</Link>
            <Link to="/display">Live display board</Link>
            {isPatientArea ? (
              <Link to="/patient/dashboard">Patient Portal</Link>
            ) : (
              <Link to="/login">Staff &amp; Admin Portal</Link>
            )}
          </div>
          <div className="vita-footer-col">
            <h4>Socials</h4>
            <div className="vita-social-links">
              <a href="https://facebook.com" aria-label="Facebook" target="_blank" rel="noreferrer">
                <FacebookIcon />
              </a>
              <a href="https://instagram.com" aria-label="Instagram" target="_blank" rel="noreferrer">
                <InstagramIcon />
              </a>
              <a href="https://linkedin.com" aria-label="LinkedIn" target="_blank" rel="noreferrer">
                <LinkedinIcon />
              </a>
              <a href="https://x.com" aria-label="X" target="_blank" rel="noreferrer">
                <XIcon />
              </a>
            </div>
          </div>
        </div>
        <div className="vita-footer-bottom vita-footer-bottom--landing">
          <div className="vita-footer-brand">
            <div className="vita-footer-name vita-footer-name--landing">Vita HealthCare</div>
            <Link className="vita-footer-book-link" to="/patient/book-appointment">
              Book a visit
            </Link>
            <p className="vita-footer-copy">
              © {new Date().getFullYear()} Vita Clinic. All rights reserved.
            </p>
          </div>
          <img
            src={SKETCHES.vaidyaKalasha}
            alt=""
            aria-hidden="true"
            className="vita-footer-engraving vita-footer-engraving-img"
          />
        </div>
      </footer>
      <BackToTopButton />
    </div>
  );
}
