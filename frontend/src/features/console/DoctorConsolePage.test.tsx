import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import type { DoctorRow } from "../../api/types";
import { ToastProvider } from "../../design/primitives";
import { DoctorConsolePage } from "./DoctorConsolePage";

const auth = {
  user: { username: "doctor1", role: "DOCTOR", doctor_id: 1 },
  has: () => true,
};

vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => auth,
}));

const WAITING = [
  {
    id: 5,
    ticket_code: "E-005",
    triage_level: 1 as const,
    status: "WAITING" as const,
    doctor_id: null,
    patient_gender: "OTHER" as const,
    arrived_at: "2026-01-12T09:00:00",
    called_at: null,
    started_at: null,
    completed_at: null,
  },
];

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter>
          <DoctorConsolePage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DoctorConsolePage", () => {
  it("calls next only once while a request is in flight", async () => {
    vi.spyOn(api, "doctors").mockResolvedValue([
      { id: 1, name: "Dr One", is_active: true, current_entry: null },
    ]);
    vi.spyOn(api, "queue").mockResolvedValue(WAITING);
    let resolve: (value: typeof WAITING[number]) => void = () => {};
    const pending = new Promise<typeof WAITING[number]>((done) => {
      resolve = done;
    });
    const callNext = vi.spyOn(api, "callNext").mockReturnValue(pending);

    renderPage();
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: /call next/i });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    await user.click(button);
    expect(callNext).toHaveBeenCalledTimes(1);
    expect(callNext).toHaveBeenCalledWith(1);

    resolve(WAITING[0]);
    expect(await screen.findByText(/patient called/i)).toBeInTheDocument();
  });

  it("shows the current patient and enables the correct transition", async () => {
    vi.spyOn(api, "doctors").mockResolvedValue([
      {
        id: 1,
        name: "Dr One",
        is_active: true,
        current_entry: {
          ...WAITING[0],
          status: "CALLED" as const,
          doctor_id: 1,
          called_at: "2026-01-12T09:05:00",
        },
      },
    ]);
    vi.spyOn(api, "queue").mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText("E-005")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /complete/i })).toBeDisabled();
  });

  it("shows a connecting state until the doctor's room resolves", async () => {
    let resolveDoctors: (value: DoctorRow[]) => void = () => {};
    const pendingDoctors = new Promise<DoctorRow[]>((done) => {
      resolveDoctors = done;
    });
    vi.spyOn(api, "doctors").mockReturnValue(pendingDoctors);
    vi.spyOn(api, "queue").mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText(/connecting/i)).toBeInTheDocument();
    expect(screen.queryByText(/no room linked/i)).not.toBeInTheDocument();
    resolveDoctors([{ id: 1, name: "Dr One", is_active: true, current_entry: null }]);
    expect(await screen.findByText(/on duty/i)).toBeInTheDocument();
  });

  it("hides call-next when the role lacks the capability", async () => {
    const original = auth.has;
    auth.has = () => false;
    vi.spyOn(api, "doctors").mockResolvedValue([
      { id: 1, name: "Dr One", is_active: true, current_entry: null },
    ]);
    vi.spyOn(api, "queue").mockResolvedValue([]);
    try {
      renderPage();
      const button = await screen.findByRole("button", { name: /call next/i });
      expect(button).toBeDisabled();
    } finally {
      auth.has = original;
    }
  });
});
