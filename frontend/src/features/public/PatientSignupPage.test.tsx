import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { PatientSignupPage } from "./PatientSignupPage";

describe("PatientSignupPage", () => {
  it("creates an anonymous demo ticket without personal fields", () => {
    render(
      <MemoryRouter initialEntries={["/patient/signup"]}>
        <PatientSignupPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/name/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Preferred department"), {
      target: { value: "Dentistry" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByRole("status")).toHaveTextContent("Your demo ticket D-");
  });
});
