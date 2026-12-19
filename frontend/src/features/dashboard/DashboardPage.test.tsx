import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, api } from "../../api/client";
import { ToastProvider } from "../../design/primitives";
import { DashboardPage } from "./DashboardPage";

vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => ({
    user: { username: "admin", role: "ADMIN" },
    has: () => true,
  }),
}));

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DashboardPage", () => {
  it("renders live queue data and the emergency banner", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([
      {
        id: 1,
        ticket_code: "E-001",
        triage_level: 1,
        status: "WAITING",
        doctor_id: null,
        patient_gender: "OTHER",
        arrived_at: new Date().toISOString(),
        called_at: null,
        started_at: null,
        completed_at: null,
      },
    ]);
    vi.spyOn(api, "doctors").mockResolvedValue([
      { id: 1, name: "Dr One", is_active: true, current_entry: null },
    ]);
    vi.spyOn(api, "summary").mockResolvedValue({
      total_entries: 4,
      by_triage: {
        EMERGENCY: { count: 1, wait_mean_min: 3, wait_median_min: 3, wait_p90_min: 3 },
        URGENT: { count: 1, wait_mean_min: 7, wait_median_min: 7, wait_p90_min: 7 },
        ROUTINE: { count: 2, wait_mean_min: 11, wait_median_min: 11, wait_p90_min: 11 },
      },
      service_mean_min: 12,
      throughput_per_hour: 3.5,
      no_show_rate: 0.1,
    });

    renderPage();
    expect(await screen.findByText("E-001")).toBeInTheDocument();
    expect(screen.getByText(/1 emergency/i)).toBeInTheDocument();
    expect(screen.getByText("Dr One")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
  });

  it("shows the empty state when nobody is waiting", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([]);
    vi.spyOn(api, "doctors").mockResolvedValue([]);
    vi.spyOn(api, "summary").mockResolvedValue({
      total_entries: 0,
      by_triage: {
        EMERGENCY: { count: 0, wait_mean_min: null, wait_median_min: null, wait_p90_min: null },
        URGENT: { count: 0, wait_mean_min: null, wait_median_min: null, wait_p90_min: null },
        ROUTINE: { count: 0, wait_mean_min: null, wait_median_min: null, wait_p90_min: null },
      },
      service_mean_min: null,
      throughput_per_hour: 0,
      no_show_rate: 0,
    });

    renderPage();
    expect(await screen.findByText("No one is waiting")).toBeInTheDocument();
    expect(screen.getAllByText("No doctors configured").length).toBeGreaterThan(0);
  });

  it("keeps the server's true effective-priority order for next in line", async () => {
    // Server order: genuine Emergency, then an aged-up Routine promoted ahead of
    // a fresh Urgent, then the fresh Urgent. Client must not re-sort by raw level.
    vi.spyOn(api, "queue").mockResolvedValue([
      {
        id: 1,
        ticket_code: "E-001",
        triage_level: 1,
        status: "WAITING",
        doctor_id: null,
        patient_gender: "OTHER",
        arrived_at: "2026-01-12T11:30:00Z",
        called_at: null,
        started_at: null,
        completed_at: null,
      },
      {
        id: 2,
        ticket_code: "R-001",
        triage_level: 3,
        status: "WAITING",
        doctor_id: null,
        patient_gender: "OTHER",
        arrived_at: "2026-01-12T09:00:00Z",
        called_at: null,
        started_at: null,
        completed_at: null,
      },
      {
        id: 3,
        ticket_code: "U-001",
        triage_level: 2,
        status: "WAITING",
        doctor_id: null,
        patient_gender: "OTHER",
        arrived_at: "2026-01-12T11:00:00Z",
        called_at: null,
        started_at: null,
        completed_at: null,
      },
    ]);
    vi.spyOn(api, "doctors").mockResolvedValue([]);
    vi.spyOn(api, "summary").mockResolvedValue({
      total_entries: 3,
      by_triage: {
        EMERGENCY: { count: 1, wait_mean_min: 2, wait_median_min: 2, wait_p90_min: 2 },
        URGENT: { count: 1, wait_mean_min: 4, wait_median_min: 4, wait_p90_min: 4 },
        ROUTINE: { count: 1, wait_mean_min: 30, wait_median_min: 30, wait_p90_min: 30 },
      },
      service_mean_min: 9,
      throughput_per_hour: 4,
      no_show_rate: 0,
    });

    renderPage();
    const emergency = await screen.findByText("E-001");
    const routine = screen.getByText("R-001");
    const urgent = screen.getByText("U-001");
    expect(
      emergency.compareDocumentPosition(routine) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      routine.compareDocumentPosition(urgent) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("shows an error state both live endpoints fail", async () => {
    vi.spyOn(api, "queue").mockRejectedValue(new ApiError("down", 503, "HTTP_503"));
    vi.spyOn(api, "doctors").mockRejectedValue(new ApiError("down", 503, "HTTP_503"));
    vi.spyOn(api, "summary").mockRejectedValue(new ApiError("down", 503, "HTTP_503"));

    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/queue API is unreachable/i)).toBeInTheDocument();
    });
  });
});
