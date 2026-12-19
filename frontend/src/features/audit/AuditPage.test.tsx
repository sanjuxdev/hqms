import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import type { EventRow, Page } from "../../api/types";
import { AuditPage } from "./AuditPage";

const SIM_EVENT: EventRow = {
  id: 1,
  entry_id: 7,
  event_type: "ARRIVED",
  from_status: null,
  to_status: "WAITING",
  doctor_id: null,
  detail: "sim:auto-xyz",
  occurred_at: new Date().toISOString(),
};
const REAL_EVENT: EventRow = {
  ...SIM_EVENT,
  id: 2,
  entry_id: 8,
  detail: null,
};

function emptyPage(): Page<EventRow> {
  return { items: [], total: 0, limit: 25, offset: 0 };
}

function renderAudit() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AuditPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AuditPage simulation markers", () => {
  it("renders a human-friendly Summary column with a SIM badge for sim-tagged events", async () => {
    vi.spyOn(api, "queueAudit").mockResolvedValue({
      items: [SIM_EVENT, REAL_EVENT],
      total: 2,
      limit: 25,
      offset: 0,
    });
    renderAudit();
    expect(await screen.findByText("Auto-simulation patient arrival")).toBeInTheDocument();
    expect(screen.getByText("SIM")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("sends simulation_only when the toggle is switched on", async () => {
    const spy = vi.spyOn(api, "queueAudit").mockResolvedValue(emptyPage());
    renderAudit();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: /simulation events only/i }));
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith(expect.stringContaining("simulation_only=true")),
    );
  });

  it("shows the event detail and simulation origin in the entry drawer", async () => {
    vi.spyOn(api, "queueAudit").mockResolvedValue({
      items: [SIM_EVENT],
      total: 1,
      limit: 25,
      offset: 0,
    });
    vi.spyOn(api, "entryDetail").mockResolvedValue({
      id: 7,
      ticket_code: "R-007",
      triage_level: 2,
      status: "WAITING",
      doctor_id: null,
      patient_gender: "MALE",
      is_simulation: true,
      source: "sim:auto-xyz",
      arrived_at: new Date().toISOString(),
      called_at: null,
      started_at: null,
      completed_at: null,
      events: [SIM_EVENT],
    });
    renderAudit();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "#7" }));
    expect(await screen.findByText(/WAITING · sim:auto-xyz/)).toBeInTheDocument();
    expect(screen.getByText(/Yes \(sim:auto-xyz\)/)).toBeInTheDocument();
  });
});