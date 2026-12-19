import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Badge, StatusBadge, TriageBadge } from "./Badge";

describe("badges", () => {
  it("never encodes triage with colour alone", () => {
    const { rerender } = render(<TriageBadge level={1} />);
    expect(screen.getByText("Emergency")).toBeInTheDocument();
    expect(screen.getByText("E")).toBeInTheDocument();

    rerender(<TriageBadge level={2} />);
    expect(screen.getByText("Urgent")).toBeInTheDocument();
    expect(screen.getByText("U")).toBeInTheDocument();

    rerender(<TriageBadge level={3} />);
    expect(screen.getByText("Routine")).toBeInTheDocument();
    expect(screen.getByText("R")).toBeInTheDocument();
  });

  it("labels every queue status", () => {
    const { rerender } = render(<StatusBadge status="WAITING" />);
    expect(screen.getByText("Waiting")).toBeInTheDocument();

    rerender(<StatusBadge status="IN_SERVICE" />);
    expect(screen.getByText("In service")).toBeInTheDocument();

    rerender(<StatusBadge status="NO_SHOW" />);
    expect(screen.getByText("No-show")).toBeInTheDocument();
  });

  it("applies the requested tone", () => {
    render(<Badge tone="danger">Append-only</Badge>);
    expect(screen.getByText("Append-only")).toHaveClass("badge-danger");
  });
});
