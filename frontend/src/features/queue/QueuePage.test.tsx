import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ToastProvider } from "../../design/primitives";
import { can, type Capability, type Role } from "../../lib/permissions";
import { QueuePage } from "./QueuePage";

const auth: { user: { username: string; role: Role; doctor_id: number | null }; has: (c: Capability) => boolean } = {
  user: { username: "reception", role: "RECEPTIONIST", doctor_id: null },
  has: (capability) => can("RECEPTIONIST", capability),
};

vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => auth,
}));

const ENTRY = {
  id: 7,
  ticket_code: "U-007",
  triage_level: 2 as const,
  status: "WAITING" as const,
  doctor_id: null,
  patient_gender: "MALE" as const,
  arrived_at: new Date().toISOString(),
  called_at: null,
  started_at: null,
  completed_at: null,
};

function renderQueue() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter>
          <QueuePage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  auth.user = { username: "reception", role: "RECEPTIONIST", doctor_id: null };
  auth.has = (capability) => can("RECEPTIONIST", capability);
});

describe("QueuePage", () => {
  it("registers a patient with the selected triage level", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([ENTRY]);
    vi.spyOn(api, "doctors").mockResolvedValue([]);
    const register = vi.spyOn(api, "registerPatient").mockResolvedValue({
      ...ENTRY,
      id: 8,
      ticket_code: "R-008",
      triage_level: 3,
    });

    renderQueue();
    const user = userEvent.setup();
    expect(await screen.findByText("U-007")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /register patient/i }));
    await user.click(screen.getByRole("button", { name: /routine/i }));
    await waitFor(() => expect(register).toHaveBeenCalledWith(3));
    expect(await screen.findByText(/R-008 registered/i)).toBeInTheDocument();
  });

  it("registers with the selected synthetic avatar gender", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([ENTRY]);
    vi.spyOn(api, "doctors").mockResolvedValue([]);
    const register = vi.spyOn(api, "registerPatient").mockResolvedValue({
      ...ENTRY,
      id: 9,
      ticket_code: "R-009",
      triage_level: 3,
      patient_gender: "FEMALE",
    });

    renderQueue();
    const user = userEvent.setup();
    expect(await screen.findByText("U-007")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /register patient/i }));
    await user.click(screen.getByRole("button", { name: /^female$/i }));
    await user.click(screen.getByRole("button", { name: /routine/i }));
    await waitFor(() => expect(register).toHaveBeenCalledWith(3, "FEMALE"));
    expect(await screen.findByText(/R-009 registered/i)).toBeInTheDocument();
  });

  it("announces the room when an emergency is auto-routed", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([ENTRY]);
    vi.spyOn(api, "doctors").mockResolvedValue([
      { id: 1, name: "OPD Room C", is_active: true, current_entry: null },
    ]);
    vi.spyOn(api, "registerPatient").mockResolvedValue({
      ...ENTRY,
      id: 10,
      ticket_code: "E-001",
      triage_level: 1,
      status: "CALLED",
      doctor_id: 1,
      called_at: new Date().toISOString(),
    });

    renderQueue();
    const user = userEvent.setup();
    expect(await screen.findByText("U-007")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /register patient/i }));
    await user.click(screen.getByRole("button", { name: /emergency/i }));
    expect(await screen.findByText(/E-001 registered/i)).toBeInTheDocument();
    expect(screen.getByText(/assigned to OPD Room C/i)).toBeInTheDocument();
  });

  it("hides registration and cancellation from a viewer", async () => {
    auth.user = { username: "viewer", role: "VIEWER", doctor_id: null };
    auth.has = (capability) => can("VIEWER", capability);
    vi.spyOn(api, "queue").mockResolvedValue([ENTRY]);
    vi.spyOn(api, "doctors").mockResolvedValue([]);
    renderQueue();
    expect(await screen.findByText("U-007")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /register patient/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /call next/i })).not.toBeInTheDocument();
  });

  it("marks simulation-generated tickets with a SIM badge", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([
      { ...ENTRY, is_simulation: true, source: "sim:auto-1" },
    ]);
    vi.spyOn(api, "doctors").mockResolvedValue([]);
    renderQueue();
    expect(await screen.findByText("U-007")).toBeInTheDocument();
    expect(screen.getByText("SIM")).toBeInTheDocument();
  });

  it("filters queue history to simulation entries only", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([]);
    vi.spyOn(api, "doctors").mockResolvedValue([]);
    const entries = vi
      .spyOn(api, "queueEntries")
      .mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 });
    renderQueue();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /^history$/i }));
    await waitFor(() => expect(entries).toHaveBeenCalled());
    await user.selectOptions(screen.getByLabelText("Filter history by origin"), "true");
    await waitFor(() =>
      expect(entries).toHaveBeenCalledWith(expect.stringContaining("is_simulation=true")),
    );
  });
});
