import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToastProvider, useToast } from "./Toast";

function Trigger() {
  const { push } = useToast();
  return (
    <button
      type="button"
      onClick={() => push({ tone: "success", title: "Saved", message: "Doctor updated." })}
    >
      Notify
    </button>
  );
}

describe("Toast", () => {
  it("announces a toast through the live region", async () => {
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Notify" }));
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.getByText("Doctor updated.")).toBeInTheDocument();
  });

  it("can be dismissed", async () => {
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Notify" }));
    await userEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });
});
