import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { ServicesPage } from "./ServicesPage";
import { SERVICES } from "./servicesCatalog";

describe("ServicesPage", () => {
  it("shows the full service catalogue in the welcome layout", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/services"]}>
        <ServicesPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Our services" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).getByRole("link", { name: "Book a visit" }),
    ).toHaveAttribute("href", "/patient/book-appointment");
    for (const service of SERVICES) {
      expect(screen.getByRole("heading", { name: service.title })).toBeInTheDocument();
    }
    expect(container.querySelectorAll(".vita-info-card img")).toHaveLength(SERVICES.length);
    for (const service of SERVICES) {
      expect(container.querySelector(`img[src="${service.image}"]`)).toBeTruthy();
    }
  });
});
