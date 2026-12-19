import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./Button";

describe("Button", () => {
  it("renders its label and fires onClick", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Call next</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Call next" }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("disables the button and announces busy while loading", () => {
    render(<Button loading>Save</Button>);
    const button = screen.getByRole("button", { name: /save/i });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
  });

  it("supports icon-only buttons with an accessible name", () => {
    render(
      <Button iconOnly aria-label="Delete doctor">
        ×
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Delete doctor" });
    expect(button).toHaveClass("btn-icon");
    expect(button).toHaveTextContent("×");
  });

  it("does not fire when disabled", async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Disabled
      </Button>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Disabled" }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
