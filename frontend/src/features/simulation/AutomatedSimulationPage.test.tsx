import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { AppShell } from "../../app/AppShell";
import { ToastProvider } from "../../design/primitives";
import { can, type Capability, type Role } from "../../lib/permissions";
import { AutomatedSimulationPage } from "./AutomatedSimulationPage";

const mockAuth: {
  user: { username: string; role: Role };
  has: (capability: Capability) => boolean;
  signOut: ReturnType<typeof vi.fn>;
} = {
  user: { username: "admin", role: "ADMIN" },
  has: (capability) => can("ADMIN", capability),
  signOut: vi.fn(),
};

vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => mockAuth,
}));

function renderInAppShell(initialEntry = "/simulation") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/simulation" element={<AutomatedSimulationPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  mockAuth.user = { username: "admin", role: "ADMIN" };
  mockAuth.has = (capability) => can("ADMIN", capability);
});

describe("AutomatedSimulationPage and Admin navigation", () => {
  it("shows both Live 3D and Automated Simulation in the Admin sidebar and renders controls", async () => {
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

    renderInAppShell("/simulation");

    const nav = screen.getByRole("navigation", { name: "Primary" });
    expect(within(nav).getByRole("link", { name: /Automated Simulation/i })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: /Live 3D/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Watch in Live 3D/i })).toHaveAttribute("href", "/live");
    expect(screen.getByRole("button", { name: /Run Automated Simulation/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Stop Simulation/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reset Simulation/i })).toBeInTheDocument();
    expect(await screen.findByText(/Occupied rooms:/i)).toBeInTheDocument();
    expect(screen.getByText(/Critical:/i)).toBeInTheDocument();
  });

  it.each(["RECEPTIONIST", "DOCTOR", "VIEWER"] as const)(
    "hides Automated Simulation from %s sidebar navigation",
    (role) => {
      mockAuth.user = { username: role.toLowerCase(), role };
      mockAuth.has = (capability) => can(role, capability);

      renderInAppShell("/simulation");

      const nav = screen.getByRole("navigation", { name: "Primary" });
      expect(within(nav).queryByRole("link", { name: /Automated Simulation/i })).not.toBeInTheDocument();
    },
  );
});
