import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ConfirmDialog, Modal } from "./Overlay";

describe("Modal", () => {
  it("renders a labelled dialog and closes on Escape", async () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Add doctor">
        <p>Body</p>
      </Modal>,
    );
    expect(screen.getByRole("dialog", { name: "Add doctor" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("applies a feature class to the dialog panel", () => {
    render(
      <Modal open onClose={() => {}} title="Account" className="vita-auth-modal">
        <p>Body</p>
      </Modal>,
    );
    expect(screen.getByRole("dialog")).toHaveClass("modal", "vita-auth-modal");
  });

  it("renders nothing when closed", () => {
    render(
      <Modal open={false} onClose={() => {}} title="Hidden">
        <p>Body</p>
      </Modal>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("ConfirmDialog", () => {
  it("runs the confirm callback and mentions the audit trail", async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onClose={() => {}}
        onConfirm={onConfirm}
        title="Cancel this ticket?"
        confirmLabel="Cancel ticket"
      />,
    );
    expect(screen.getByText(/audit log/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel ticket" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
