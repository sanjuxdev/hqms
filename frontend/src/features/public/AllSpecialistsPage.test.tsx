import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { AllSpecialistsPage } from "./AllSpecialistsPage";

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/all-specialists"]}>
      <AllSpecialistsPage />
    </MemoryRouter>,
  );
}

describe("AllSpecialistsPage", () => {
  it("lists every requested title with synthetic doctors and descriptions", () => {
    const { container } = renderPage();

    expect(screen.getByRole("heading", { name: "All specialists" })).toBeInTheDocument();
    expect(
      screen.getByText(/Here is the list of doctor titles found in a high-end hospital/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Primary & General Care" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cardiologist" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /palliative care specialist/i }),
    ).toBeInTheDocument();
    const medicalRoles = screen.getByRole("region", { name: "Medical Specialists roles" });
    expect(medicalRoles.querySelectorAll("button")).toHaveLength(16);
    expect(container.querySelectorAll(".specialist-panel-card").length).toBeGreaterThan(15);
    expect(container.querySelectorAll('img[src^="/images/doctors/"]').length).toBeGreaterThan(15);
    expect(screen.getByRole("button", { name: "Next department" })).toBeInTheDocument();
  });

  it("filters the directory by search text", () => {
    renderPage();

    fireEvent.change(screen.getByLabelText("Search specialists"), {
      target: { value: "Neurologist" },
    });

    expect(screen.getByLabelText("Search specialists")).toHaveValue("Neurologist");
    expect(screen.queryByRole("button", { name: /general surgeon/i })).not.toBeInTheDocument();
  });

  it("renders a horizontal doctor rail with arrow controls in every panel", () => {
    const { container } = renderPage();

    expect(container.querySelectorAll(".specialist-panel").length).toBe(7);
    expect(container.querySelectorAll(".specialist-panel-cards").length).toBe(7);
    expect(screen.getAllByRole("button", { name: "Previous doctor" }).length).toBe(7);
    expect(screen.getAllByRole("button", { name: "Next doctor" }).length).toBe(7);
    for (const rail of container.querySelectorAll(".specialist-panel-cards")) {
      expect(rail).toHaveAttribute("role", "region");
      expect(rail).toHaveAttribute("tabindex", "0");
    }
    // Role buttons expose the bare title as their accessible name.
    expect(screen.getByRole("button", { name: "Neurologist" })).toBeInTheDocument();
    // Clicking a rail arrow never throws, even without layout (jsdom).
    fireEvent.click(screen.getAllByRole("button", { name: "Next doctor" })[0]);
  });

  it("omits Patient Portal and Book Appointment from the top navigation", () => {
    renderPage();

    const nav = screen.getByRole("navigation", { name: "Public navigation" });
    expect(nav).toHaveTextContent("Home");
    expect(nav).not.toHaveTextContent(/Patient Portal/i);
    expect(nav).not.toHaveTextContent(/Book Appointment/i);
  });

  it("keeps every visible rail populated while filtering", () => {
    const { container } = renderPage();

    fireEvent.change(screen.getByLabelText("Search specialists"), {
      target: { value: "Neurologist" },
    });

    const rails = container.querySelectorAll(".specialist-panel-cards");
    expect(rails.length).toBe(2);
    for (const rail of rails) {
      expect(rail.querySelectorAll(".specialist-panel-card").length).toBeGreaterThan(0);
    }
  });
});
