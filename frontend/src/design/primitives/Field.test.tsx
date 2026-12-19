import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Field, Switch, TextInput } from "./Field";

describe("Field", () => {
  it("links the label, hint, and input", () => {
    render(
      <Field label="Email" htmlFor="email" hint="Synthetic accounts only.">
        <TextInput id="email" />
      </Field>,
    );
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByText("Synthetic accounts only.")).toBeInTheDocument();
  });

  it("shows an error instead of a hint and marks the input invalid", () => {
    render(
      <Field label="Password" htmlFor="password" hint="Hidden" error="Required">
        <TextInput id="password" invalid />
      </Field>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Required");
    expect(screen.queryByText("Hidden")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("Switch", () => {
  it("exposes a switch role and reports changes", async () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Chime" />);
    await userEvent.click(screen.getByRole("switch", { name: "Chime" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
