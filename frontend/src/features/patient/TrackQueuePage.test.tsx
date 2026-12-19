import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import type { Snapshot } from "../../api/types";
import { TrackQueuePage } from "./TrackQueuePage";

const SNAPSHOT: Snapshot = {
  now_serving: [
    {
      id: 1,
      ticket_code: "E-001",
      triage_level: 1,
      status: "IN_SERVICE",
      doctor_id: 1,
      patient_gender: "OTHER",
      arrived_at: "2026-01-01T09:00:00Z",
      called_at: "2026-01-01T09:05:00Z",
      started_at: "2026-01-01T09:06:00Z",
      completed_at: null,
    },
  ],
  next: [
    {
      id: 2,
      ticket_code: "R-014",
      triage_level: 3,
      status: "WAITING",
      doctor_id: null,
      patient_gender: "OTHER",
      arrived_at: "2026-01-01T09:10:00Z",
      called_at: null,
      started_at: null,
      completed_at: null,
    },
  ],
};

describe("TrackQueuePage", () => {
  it("renders ticket codes from snapshot entries without React child errors", async () => {
    vi.spyOn(api, "snapshot").mockResolvedValue(SNAPSHOT);
    vi.spyOn(api, "me").mockRejectedValue(new Error("anonymous"));

    render(
      <MemoryRouter initialEntries={["/patient/track-queue"]}>
        <TrackQueuePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("E-001")).toBeInTheDocument();
    expect(screen.getAllByText("R-014").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Your Place in the Queue" })).toBeInTheDocument();
  });
});
