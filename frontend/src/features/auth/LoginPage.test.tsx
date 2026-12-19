import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { ApiError, api } from "../../api/client";
import type { AuthUser } from "../../api/types";
import { ToastProvider } from "../../design/primitives";
import { AuthProvider } from "../../auth/AuthProvider";
import { LoginPage } from "./LoginPage";

const ADMIN: AuthUser = {
  id: "user-admin",
  username: "admin",
  email: "admin@hqms.local",
  role: "ADMIN",
  doctor_id: null,
  is_active: true,
  permissions: ["queue:read", "users:manage"],
};

const DOCTOR: AuthUser = {
  ...ADMIN,
  id: "user-doctor",
  username: "doctor1",
  role: "DOCTOR",
  doctor_id: 1,
  permissions: ["queue:read", "queue:call"],
};

function renderLogin() {
  return render(
    <ToastProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={["/login"]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/admin/dashboard" element={<div>Operations dashboard</div>} />
            <Route path="/console" element={<div>Doctor console</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </ToastProvider>,
  );
}

function mockAnonymous() {
  vi.spyOn(api, "me").mockRejectedValue(
    new ApiError("Sign in to continue", 401, "UNAUTHENTICATED"),
  );
  vi.spyOn(api, "demoAccounts").mockResolvedValue({
    enabled: false,
    password: "",
    accounts: [],
  });
}

describe("LoginPage", () => {
  it("shows a clear error for bad credentials without navigating", async () => {
    mockAnonymous();
    const login = vi
      .spyOn(api, "login")
      .mockRejectedValue(new ApiError("Those details do not match an active account", 401, "INVALID_CREDENTIALS"));
    renderLogin();
    const user = userEvent.setup();
    await screen.findByLabelText(/email or username/i);
    await user.type(screen.getByLabelText(/email or username/i), "admin");
    await user.type(screen.getByLabelText(/^password$/i), "wrong-password");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));
    expect(await screen.findByText(/do not match an active account/i)).toBeInTheDocument();
    expect(login).toHaveBeenCalledWith({ username: "admin", password: "wrong-password" });
    expect(screen.queryByText("Operations dashboard")).not.toBeInTheDocument();
  });

  it("signs an admin in and redirects to the dashboard", async () => {
    mockAnonymous();
    const login = vi.spyOn(api, "login").mockResolvedValue(ADMIN);
    renderLogin();
    const user = userEvent.setup();
    await screen.findByLabelText(/email or username/i);
    await user.type(screen.getByLabelText(/email or username/i), "admin@hqms.local");
    await user.type(screen.getByLabelText(/^password$/i), "correct-password");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));
    expect(await screen.findByText("Operations dashboard")).toBeInTheDocument();
    expect(login).toHaveBeenCalledWith({
      email: "admin@hqms.local",
      password: "correct-password",
    });
  });

  it("redirects a doctor to the console after sign-in", async () => {
    mockAnonymous();
    vi.spyOn(api, "login").mockResolvedValue(DOCTOR);
    renderLogin();
    const user = userEvent.setup();
    await screen.findByLabelText(/email or username/i);
    await user.type(screen.getByLabelText(/email or username/i), "doctor1");
    await user.type(screen.getByLabelText(/^password$/i), "correct-password");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));
    expect(await screen.findByText("Doctor console")).toBeInTheDocument();
  });

  it("does not claim an expired session on a first anonymous visit", async () => {
    mockAnonymous();
    renderLogin();
    await screen.findByLabelText(/email or username/i);
    expect(screen.queryByText(/your session expired/i)).not.toBeInTheDocument();
  });

  it("announces an expired session after a 401 event", async () => {
    mockAnonymous();
    renderLogin();
    await screen.findByLabelText(/email or username/i);
    act(() => {
      window.dispatchEvent(new CustomEvent("hqms:unauthorized"));
    });
    expect(await screen.findByText(/your session expired/i)).toBeInTheDocument();
  });

  it("fills the form when a demo role is clicked", async () => {
    mockAnonymous();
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
          username: "doctor1",
          role: "DOCTOR",
          label: "Doctor",
          description: "Own console: call, start, and complete patients",
        },
      ],
    });
    renderLogin();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: /fill administrator demo sign-in/i }),
    );
    expect(screen.getByLabelText(/email or username/i)).toHaveValue("admin");
    expect(screen.getByLabelText(/^password$/i)).toHaveValue("hqms-demo-1234");
    expect(screen.getByRole("button", { name: /^sign in$/i })).toHaveFocus();
    expect(screen.getByText(/administrator credentials filled/i)).toBeInTheDocument();
  });

  it("shows the Google button only in Supabase auth mode", async () => {
    mockAnonymous();
    renderLogin();
    await screen.findByLabelText(/email or username/i);
    expect(screen.queryByRole("link", { name: /continue with google/i })).not.toBeInTheDocument();

    vi.stubEnv("VITE_AUTH_MODE", "supabase");
    renderLogin();
    await waitFor(() => {
      expect(screen.getAllByRole("link", { name: /continue with google/i })[0]).toHaveAttribute(
        "href",
        "/api/auth/oauth/start",
      );
    });
    vi.unstubAllEnvs();
  });

  it("renders the hospital name, directory specialists, and hospital queue management system subtitle", async () => {
    mockAnonymous();
    vi.spyOn(api, "doctorDirectory").mockResolvedValue([
      {
        id: 1,
        name: "Dr. Elena Vance",
        display_name: "Dr. Elena Vance",
        designation: "Chief Cardiologist",
        department: "Cardiology",
        avatar_url: "/avatars/dr-elena.svg",
        experience_years: 14,
        bio: "Leads acute cardiac triage.",
        is_active: true,
        is_busy: false,
      },
    ]);
    renderLogin();
    await screen.findByLabelText(/email or username/i);
    expect(screen.getAllByText(/Vita Healthcare/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/hospital queue management system/i).length).toBeGreaterThan(0);
    expect((await screen.findAllByText("Dr. Elena Vance")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Chief Cardiologist/i).length).toBeGreaterThan(0);
  });
});
