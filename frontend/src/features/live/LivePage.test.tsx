import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ForwardedRef } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ToastProvider } from "../../design/primitives";
import type { Capability } from "../../lib/permissions";
import {
  AUTO_SIM_PACING,
  AutoSimProvider,
  jitteredDelay,
} from "../simulation/AutoSimProvider";
import { LivePage } from "./LivePage";

const auth: { has: (capability: Capability) => boolean; user?: { role: string } } = {
  has: () => true,
  user: { role: "ADMIN" },
};

vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => auth,
}));

// The WebGL clinic scene cannot render in jsdom; stub it with a no-op handle.
vi.mock("./ClinicScene", async () => {
  const { forwardRef, createElement, useImperativeHandle } = await import("react");
  return {
    ClinicScene: forwardRef(function ClinicSceneStub(
      props: {
        floor?: string | number;
        exteriorMode?: string;
        waiting?: Array<{ id: number; ticket_code: string }>;
        onSelectFloor?: (floor: 1 | 2 | 3 | 4 | 5) => void;
        onHoverFloor?: (floor: 1 | 2 | 3 | 4 | 5 | null) => void;
        onSelectPatient?: (entry: { id: number; ticket_code: string }) => void;
      },
      ref: ForwardedRef<{
        zoomIn(): void;
        zoomOut(): void;
        setZoom(level: number): void;
        resetView(): void;
      }>,
    ) {
      useImperativeHandle(ref, () => ({
        zoomIn: () => {},
        zoomOut: () => {},
        setZoom: () => {},
        resetView: () => {},
      }));
      const firstPatient = props.waiting?.[0];
      return createElement(
        "div",
        {
          "data-testid": "clinic-scene-stub",
          "data-floor": String(props.floor ?? "all"),
          "data-exterior": String(props.exteriorMode ?? "building"),
        },
        createElement(
          "button",
          {
            type: "button",
            onClick: () => props.onSelectFloor?.(3),
            onMouseEnter: () => props.onHoverFloor?.(3),
          },
          "Select 3D Floor 3",
        ),
        firstPatient
          ? createElement(
              "button",
              {
                type: "button",
                onClick: () => props.onSelectPatient?.(firstPatient),
              },
              `Select 3D Ticket ${firstPatient.ticket_code}`,
            )
          : null,
      );
    }),
  };
});

function renderLive() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AutoSimProvider>
          <MemoryRouter>
            <LivePage />
          </MemoryRouter>
        </AutoSimProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function mockScenarioEndpoint() {
  vi.spyOn(api, "autoSimScenario").mockResolvedValue({
    scenario: "standard",
    title: "Standard",
    description: "35 patients",
    total_patients: 35,
    patients: [],
    scenarios: [
      { id: "short", title: "Short", description: "15 patients", total_patients: 15 },
      { id: "standard", title: "Standard", description: "35 patients", total_patients: 35 },
      { id: "extended", title: "Extended", description: "60 patients", total_patients: 60 },
    ],
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  auth.has = () => true;
  auth.user = { role: "ADMIN" };
});

describe("LivePage auto simulation push button", () => {
  it("renders the Auto Simulation push button inside the Live 3D stage and omits Simulation lab", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([]);
    vi.spyOn(api, "doctors").mockResolvedValue([
      { id: 1, name: "OPD Room A", is_active: true, current_entry: null },
    ]);
    mockScenarioEndpoint();

    renderLive();
    const user = userEvent.setup();

    const simBtn = await screen.findByRole("button", { name: /auto simulation · all floors/i });
    expect(simBtn).toBeInTheDocument();
    expect(simBtn).toHaveAttribute("aria-pressed", "false");
    expect(simBtn.closest(".clinic-stage")).not.toBeNull();
    expect(screen.queryByRole("link", { name: /simulation lab/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /F2 · Medical/i }));
    expect(
      await screen.findByRole("button", { name: /auto simulation · floor 2/i }),
    ).toBeInTheDocument();
  });

  it("opens the patient arrival log popover on right-click with 2× speed default and reset", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([]);
    vi.spyOn(api, "doctors").mockResolvedValue([]);
    mockScenarioEndpoint();
    vi.spyOn(api, "autoSimReset").mockResolvedValue({ cleared: 0 });

    const { fireEvent } = await import("@testing-library/react");
    renderLive();
    const user = userEvent.setup();

    const simBtn = await screen.findByRole("button", { name: /auto simulation · all floors/i });
    fireEvent.contextMenu(simBtn);

    const dialog = await screen.findByRole("dialog", { name: /simulation patient log/i });
    expect(within(dialog).getByText("Simulation Log")).toBeInTheDocument();
    expect(within(dialog).getByRole("group", { name: /simulation speed/i })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "2×" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const speed4 = within(dialog).getByRole("button", { name: "4×" });
    await user.click(speed4);
    expect(speed4).toHaveAttribute("aria-pressed", "true");

    await user.click(within(dialog).getByRole("button", { name: /^reset$/i }));
    expect(await screen.findByText(/Simulation reset/i)).toBeInTheDocument();
  });

  it("starts floor-specific simulation when left-clicked on a selected floor", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([]);
    vi.spyOn(api, "doctors").mockResolvedValue([]);
    vi.spyOn(api, "autoSimScenario").mockResolvedValue({
      scenario: "standard",
      title: "Standard",
      description: "1 patient",
      total_patients: 1,
      patients: [
        {
          patient_id: "P001",
          condition: "Normal",
          priority: "Low",
          triage_level: 3,
          gender: "FEMALE",
          age: 29,
          symptom: "Routine checkup",
          room_preference: null,
        },
      ],
      scenarios: [{ id: "standard", title: "Standard", description: "1 patient", total_patients: 1 }],
    });
    const stepSpy = vi.spyOn(api, "autoSimStep").mockResolvedValue({
      scenario: "standard",
      scenario_title: "Standard",
      step_index: 0,
      total_steps: 1,
      patient_id: "P001",
      age: 29,
      symptom: "Routine checkup",
      entry: {
        id: 101,
        ticket_code: "R-101",
        triage_level: 3,
        patient_gender: "FEMALE",
        status: "CALLED",
        doctor_id: 21,
        arrived_at: "2026-12-19T12:00:00Z",
        called_at: "2026-12-19T12:00:00Z",
        started_at: null,
        completed_at: null,
      },
      assessment: {
        patient_id: "P001",
        condition: "Normal",
        priority: "Low",
        triage_level: 3,
        assessment_status: "Completed",
        room_requirements: [],
        reason: "Routine checkup",
      },
      assigned_room: "RM 201 · Cardiologist",
      assigned_room_id: 21,
      assigned_room_title: "Cardiologist",
      assigned_room_code: "RM 201",
      predecessor_ticket: null,
      predecessor_room: null,
      predecessor_room_title: null,
      predecessor_room_code: null,
      inherited_room: false,
      routing_reason: "Assigned on Floor 2 to RM 201 · Cardiologist",
      lifecycle_updates: [],
      waiting_count: 0,
      waiting_capacity: 36,
      occupied_rooms: 1,
      total_active_rooms: 62,
    });

    const { fireEvent } = await import("@testing-library/react");
    renderLive();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /F2 · Medical/i }));
    const floorBtn = await screen.findByRole("button", { name: /auto simulation · floor 2/i });
    await user.click(floorBtn);

    await waitFor(
      () => expect(stepSpy).toHaveBeenCalledWith(expect.any(String), 0, "standard", 2),
      { timeout: 5000 },
    );

    // Right-click opens log showing Regular condition badge for P001 / R-101.
    fireEvent.contextMenu(floorBtn);
    const dialog = await screen.findByRole("dialog", { name: /simulation patient log/i });
    expect(await within(dialog).findByText("R-101")).toBeInTheDocument();
    expect(within(dialog).getByText("Regular")).toBeInTheDocument();
  });

  it("hides the Auto Simulation push button from non-admin roles even with simulation:use", async () => {
    auth.has = () => true;
    auth.user = { role: "RECEPTIONIST" };
    vi.spyOn(api, "queue").mockResolvedValue([]);
    vi.spyOn(api, "doctors").mockResolvedValue([]);

    renderLive();
    expect(await screen.findByText("Live 3D")).toBeInTheDocument();
    await waitFor(() => expect(api.queue).toHaveBeenCalled());
    expect(
      screen.queryByRole("button", { name: /auto simulation/i }),
    ).not.toBeInTheDocument();
  });

  it("switches hospital floors and displays room titles instead of doctor names", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([]);
    vi.spyOn(api, "doctors").mockResolvedValue([
      { id: 1, name: "OPD Room A", is_active: true, current_entry: null },
      { id: 2, name: "OPD Room B", is_active: true, current_entry: null },
    ]);
    mockScenarioEndpoint();

    renderLive();
    const user = userEvent.setup();

    expect(await screen.findByText("Vita HealthCare Building (5 floors)")).toBeInTheDocument();
    expect(screen.getByTestId("clinic-scene-stub")).toHaveAttribute("data-floor", "all");
    expect(screen.getByTestId("clinic-scene-stub")).toHaveAttribute("data-exterior", "building");

    await user.click(screen.getByRole("button", { name: /^cutaway$/i }));
    expect(await screen.findByText("Hospital tower cutaway (5 floors)")).toBeInTheDocument();
    expect(screen.getByTestId("clinic-scene-stub")).toHaveAttribute("data-exterior", "cutaway");

    await user.click(screen.getByRole("button", { name: /F1 · Ground/i }));
    expect(await screen.findByText("Floor 1 — Ground OPD & Emergency")).toBeInTheDocument();
    expect(screen.getByTestId("clinic-scene-stub")).toHaveAttribute("data-floor", "1");
    expect(screen.getByText("Cardiology")).toBeInTheDocument();
    expect(screen.getByText("Pulmonology")).toBeInTheDocument();
    expect(screen.queryByText("OPD Room A")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /F2 · Medical/i }));
    expect(await screen.findByText("Floor 2 — Medical Specialties")).toBeInTheDocument();
    expect(screen.getByTestId("clinic-scene-stub")).toHaveAttribute("data-floor", "2");
    expect(screen.getByText("48 seats ready")).toBeInTheDocument();
    expect(screen.getByText("RM 201")).toBeInTheDocument();
    expect(screen.getByText("Neurologist")).toBeInTheDocument();

    // Clicking Back to Building returns to All Floors, then clicking Floor 3 in 3D zooms into it.
    await user.click(screen.getByRole("button", { name: /back to building/i }));
    expect(await screen.findByText("Vita HealthCare Building (5 floors)")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /select 3d floor 3/i }));
    expect(await screen.findByText("Floor 3 — Surgical Wing — Condition")).toBeInTheDocument();
    expect(screen.getByTestId("clinic-scene-stub")).toHaveAttribute("data-floor", "3");
    expect(screen.getByText("48 seats ready")).toBeInTheDocument();
  });

  it("opens patient quick-action modal when clicking a 3D ticket badge above a patient", async () => {
    vi.spyOn(api, "queue").mockResolvedValue([
      {
        id: 42,
        ticket_code: "U-042",
        triage_level: 2,
        patient_gender: "FEMALE",
        status: "WAITING",
        doctor_id: null,
        arrived_at: "2026-12-19T12:00:00Z",
        called_at: null,
        started_at: null,
        completed_at: null,
      },
    ]);
    vi.spyOn(api, "doctors").mockResolvedValue([
      { id: 1, name: "OPD Room A", is_active: true, current_entry: null },
    ]);
    mockScenarioEndpoint();

    renderLive();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Select 3D Ticket U-042" }));
    expect(await screen.findByText("Patient U-042")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open in live queue/i })).toHaveAttribute(
      "href",
      "/queue?ticket=U-042",
    );
    expect(screen.getByRole("button", { name: /call to room/i })).toBeInTheDocument();
  });
});

describe("auto simulation pacing", () => {
  it("paces arrivals, assessments, and settling at brisk realistic intervals", () => {
    expect(AUTO_SIM_PACING.arrivalMs).toBeGreaterThanOrEqual(1000);
    expect(AUTO_SIM_PACING.assessmentMs).toBeGreaterThanOrEqual(1000);
    expect(AUTO_SIM_PACING.settleMs).toBeGreaterThanOrEqual(1500);
    expect(AUTO_SIM_PACING.jitterRatio).toBeGreaterThan(0);
  });

  it("jitters delays within +/-30% of the base value", () => {
    for (let index = 0; index < 100; index += 1) {
      const value = jitteredDelay(1000);
      expect(value).toBeGreaterThanOrEqual(700);
      expect(value).toBeLessThanOrEqual(1300);
    }
  });
});