import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { AuthProvider } from "../../auth/AuthProvider";
import { PublicLandingPage } from "./PublicLandingPage";
import { SERVICES } from "./servicesCatalog";
import { SKETCHES } from "./sketches";

function renderLandingPage() {
  return render(
    <MemoryRouter initialEntries={["/welcome"]}>
      <AuthProvider>
        <PublicLandingPage />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe("PublicLandingPage", () => {
  beforeEach(() => {
    // Keep demo-account chips deterministic; individual tests can override.
    vi.spyOn(api, "demoAccounts").mockRejectedValue(new Error("Demo accounts unavailable"));
  });

  it("keeps the specialist destination available and explains directory failures", async () => {
    vi.spyOn(api, "doctorDirectory").mockRejectedValue(new Error("Network unavailable"));

    renderLandingPage();

    expect(screen.getByRole("heading", { name: "Your health — our priority." })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /a thoughtful team, here for every step/i })).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Our specialist directory is temporarily unavailable.",
    );
    expect(
      within(screen.getByRole("navigation", { name: "Public navigation" })).getByRole("link", {
        name: /our specialists/i,
      }),
    ).toHaveAttribute("href", "#specialists");
    expect(
      screen.getAllByRole("link", { name: /book a visit/i }).map((link) => link.getAttribute("href")),
    ).toContain("/patient/book-appointment");
  });

  it("matches the reference hero with inline username and password access", async () => {
    vi.spyOn(api, "doctorDirectory").mockResolvedValue([]);

    renderLandingPage();
    await waitFor(() =>
      expect(screen.queryByText("Loading our specialist directory…")).not.toBeInTheDocument(),
    );

    const heading = screen.getByRole("heading", { name: "Your health — our priority." });
    expect(heading).toHaveTextContent(/Your Health\s*Our Priority/);
    expect(
      screen.getByText(
        "Providing exceptional and personalized medical care to enhance your health and well-being",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("New patient?")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign in or sign up" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create account" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create account" })).not.toBeInTheDocument();
    expect(screen.queryByText(/ticket code/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Menu" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/same sign in|staff use/i);
    const nav = screen.getByRole("navigation", { name: "Public navigation" });
    for (const label of [/about us/i, /services/i, /specialists/i, /reviews/i]) {
      expect(within(nav).getByRole("link", { name: label })).toBeInTheDocument();
    }
    expect(document.querySelector(`img[src="${SKETCHES.tulsiConsultation}"]`)).toBeTruthy();
    expect(document.querySelector(`img[src="${SKETCHES.vaidyaKalasha}"]`)).toBeTruthy();
  });

  it("uses the reference page sections and anatomical diagrams", async () => {
    vi.spyOn(api, "doctorDirectory").mockResolvedValue([]);

    renderLandingPage();
    await waitFor(() =>
      expect(screen.queryByText("Loading our specialist directory…")).not.toBeInTheDocument(),
    );

    for (const name of ["Why Vita Clinic?", "Our specialists", "Our services"]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    }
    expect(
      screen.getAllByText("Excellent service and professional team at Vita Clinic. Highly recommend"),
    ).toHaveLength(2);
    expect(screen.queryByRole("link", { name: /view all services/i })).not.toBeInTheDocument();
    for (const service of SERVICES) {
      expect(screen.getByRole("heading", { name: service.title })).toBeInTheDocument();
      expect(document.querySelector(`img[src="${service.image}"]`)).toBeTruthy();
    }
    expect(screen.getAllByText("Jake Wilson, Patient")).toHaveLength(2);
    expect(screen.getByRole("region", { name: "Patient reviews auto-scroll" })).toBeInTheDocument();
    expect(screen.getByText("Priya Nair, Patient")).toBeInTheDocument();
  });

  it("opens sign-in and create-account forms on the welcome page without ticket codes", async () => {
    vi.spyOn(api, "doctorDirectory").mockResolvedValue([]);
    const login = vi.spyOn(api, "login").mockResolvedValue({
      id: "u-1",
      username: "patient.one",
      email: null,
      role: "PATIENT",
      doctor_id: null,
      is_active: true,
      permissions: [],
    });

    renderLandingPage();

    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "#signin");
    expect(screen.getByRole("link", { name: "Sign up" })).toHaveAttribute("href", "#signin");
    expect(document.querySelector('a[href="/patient/signup"]')).toBeNull();
    expect(screen.getByRole("link", { name: /view specialists/i })).toHaveAttribute(
      "href",
      "/all-specialists",
    );
    for (const name of ["Facebook", "Instagram", "LinkedIn", "X"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(
      await screen.findByRole("region", { name: "Specialist directory auto-scroll" }),
    ).toBeInTheDocument();
    // The pause button and caption were replaced by idle-aware auto-scroll
    expect(
      screen.queryByRole("button", { name: /Pause specialist scroll|Resume specialist scroll/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/same directory as/)).not.toBeInTheDocument();
    for (const image of [
      SKETCHES.botanicalGathering,
      SKETCHES.nadiPariksha,
      SKETCHES.familyWellness,
    ]) {
      expect(document.querySelector(`img[src="${image}"]`)).toBeTruthy();
    }
    // Marquee portraits come from doc-images/no_names via /images/specialists/
    expect(
      document.querySelector('img[src="/images/specialists/general-physician-internist-1.jpg"]'),
    ).toBeTruthy();
    expect(document.querySelectorAll("img.vita-marquee-img").length).toBe(248);

    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Sign In" })).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Ticket code")).not.toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(/staff|patients continue|same sign in/i);
    expect(dialog).not.toHaveTextContent(/secure access/i);
    fireEvent.change(within(dialog).getByLabelText("Username"), {
      target: { value: "patient.one" },
    });
    fireEvent.change(within(dialog).getByLabelText("Password"), {
      target: { value: "patient-pass-123" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Sign In" }));
    await waitFor(() =>
      expect(login).toHaveBeenCalledWith({
        username: "patient.one",
        password: "patient-pass-123",
      }),
    );
  });

  it("fills demo credentials from clickable role chips in the sign-in modal", async () => {
    vi.spyOn(api, "doctorDirectory").mockResolvedValue([]);
    vi.spyOn(api, "demoAccounts").mockResolvedValue({
      enabled: true,
      password: "hqms-demo-1234",
      accounts: [
        {
          username: "admin",
          role: "ADMIN",
          label: "Administrator",
          description: "Queue, staff, users, analytics, settings",
        },
        {
          username: "reception",
          role: "RECEPTIONIST",
          label: "Reception",
          description: "Register and cancel tickets, run the live queue",
        },
        {
          username: "doctor1",
          role: "DOCTOR",
          label: "Doctor",
          description: "Own console: call, start, and complete patients",
        },
        {
          username: "viewer",
          role: "VIEWER",
          label: "Viewer",
          description: "Read-only analytics and audit trail",
        },
      ],
    });

    renderLandingPage();
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    const dialog = await screen.findByRole("dialog");

    const chips = await within(dialog).findAllByRole("button", { name: /demo sign-in/i });
    expect(chips).toHaveLength(4);

    fireEvent.click(within(dialog).getByRole("button", { name: "Fill Administrator demo sign-in" }));
    expect(within(dialog).getByLabelText("Username")).toHaveValue("admin");
    expect(within(dialog).getByLabelText("Password")).toHaveValue("hqms-demo-1234");
    expect(within(dialog).getByText(/Administrator credentials filled/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Fill Viewer demo sign-in" }));
    expect(within(dialog).getByLabelText("Username")).toHaveValue("viewer");
    expect(within(dialog).getByLabelText("Password")).toHaveValue("hqms-demo-1234");
  });

  it("switches between the two inline account forms without leaving the welcome page", async () => {
    vi.spyOn(api, "doctorDirectory").mockResolvedValue([]);

    renderLandingPage();

    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    const signInDialog = await screen.findByRole("dialog");
    expect(within(signInDialog).getByRole("heading", { name: "Sign In" })).toBeInTheDocument();

    fireEvent.click(
      within(signInDialog).getByRole("button", { name: "New here? Create an account" }),
    );
    const signUpDialog = await screen.findByRole("dialog");
    expect(
      within(signUpDialog).getByRole("heading", { name: "Create your account" }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(signUpDialog).getByRole("button", { name: "Already registered? Sign in" }),
    );
    expect(
      within(await screen.findByRole("dialog")).getByRole("heading", { name: "Sign In" }),
    ).toBeInTheDocument();
  });

  it("creates an account inline on the welcome page", async () => {
    vi.spyOn(api, "doctorDirectory").mockResolvedValue([]);
    const register = vi.spyOn(api, "createPatientAccount").mockResolvedValue({
      id: "u-2",
      username: "new.patient",
      email: null,
      role: "PATIENT",
      doctor_id: null,
      is_active: true,
      permissions: [],
    });
    vi.spyOn(api, "me").mockResolvedValue({
      id: "u-2",
      username: "new.patient",
      email: null,
      role: "PATIENT",
      doctor_id: null,
      is_active: true,
      permissions: [],
    });

    renderLandingPage();

    const scrollSpy = vi.fn();
    const signinCard = document.getElementById("signin")!;
    signinCard.scrollIntoView = scrollSpy;

    // Header Sign in / Sign up links scroll to #signin instead of opening the modal
    fireEvent.click(screen.getByRole("link", { name: "Sign in" }));
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(signinCard).toHaveClass("is-zoomed");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Sign up" }));
    expect(scrollSpy).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Clicking the action button inside #signin opens the account creation modal
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Username"), {
      target: { value: "new.patient" },
    });
    fireEvent.change(within(dialog).getByLabelText("Password"), {
      target: { value: "patient-pass-123" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));
    await waitFor(() =>
      expect(register).toHaveBeenCalledWith({
        username: "new.patient",
        password: "patient-pass-123",
      }),
    );
  });

  it("renders the full specialist directory and auto-scrolls until the page goes idle", async () => {
    vi.spyOn(api, "doctorDirectory").mockResolvedValue([]);
    vi.useFakeTimers();

    renderLandingPage();
    // Flush the mocked directory fetch and mount effects
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // Names come from the /all-specialists directory; the duplicated loop copy is aria-hidden
    const vanceHeadings = screen.getAllByRole("heading", { name: "Dr. Elena Vance" });
    expect(vanceHeadings).toHaveLength(1);
    expect(screen.getAllByText("Dr. Elena Vance")).toHaveLength(2);
    expect(screen.getAllByText(/cardiologist/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("region", { name: "Specialist directory auto-scroll" })).toBeInTheDocument();

    const track = document.querySelector(".vita-specialist-marquee-track");
    const reviewTrack = document.querySelector(".vita-review-marquee-track");
    expect(track).not.toHaveClass("is-paused");
    expect(reviewTrack).not.toHaveClass("is-paused");

    // Idle longer than the 5s threshold (no interaction) => both marquees stop
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(track).toHaveClass("is-paused");
    expect(reviewTrack).toHaveClass("is-paused");

    // Any user interaction resumes both scrolls and restarts the idle timer
    await act(async () => {
      window.dispatchEvent(new Event("pointermove"));
    });
    expect(track).not.toHaveClass("is-paused");
    expect(reviewTrack).not.toHaveClass("is-paused");

    // Window losing focus (inactive page) immediately pauses both scrolls
    await act(async () => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(track).toHaveClass("is-paused");
    expect(reviewTrack).toHaveClass("is-paused");

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(track).not.toHaveClass("is-paused");
    expect(reviewTrack).not.toHaveClass("is-paused");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(track).toHaveClass("is-paused");
    expect(reviewTrack).toHaveClass("is-paused");

    vi.useRealTimers();
  });
});
