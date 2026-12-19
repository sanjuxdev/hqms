import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DataTable, type Column } from "./DataTable";

interface Row {
  id: number;
  ticket: string;
}

const columns: Column<Row>[] = [
  { key: "ticket", header: "Ticket", render: (row) => <span className="mono">{row.ticket}</span> },
];

describe("DataTable", () => {
  it("renders a row per record", () => {
    render(
      <DataTable
        caption="Queue"
        columns={columns}
        rows={[
          { id: 1, ticket: "E-001" },
          { id: 2, ticket: "U-014" },
        ]}
        rowKey={(row) => row.id}
      />,
    );
    expect(screen.getByRole("table", { name: "Queue" })).toBeInTheDocument();
    expect(screen.getByText("E-001")).toBeInTheDocument();
    expect(screen.getByText("U-014")).toBeInTheDocument();
  });

  it("shows the empty message when there are no rows", () => {
    render(
      <DataTable
        columns={columns}
        rows={[]}
        rowKey={(row) => row.id}
        empty="No one is waiting."
      />,
    );
    expect(screen.getByText("No one is waiting.")).toBeInTheDocument();
  });

  it("keeps all columns in the header", () => {
    const many: Column<Row>[] = [
      ...columns,
      { key: "numeric", header: "Waited", numeric: true, render: () => "4m" },
    ];
    render(<DataTable columns={many} rows={[{ id: 1, ticket: "R-001" }]} rowKey={(row) => row.id} />);
    expect(screen.getByRole("columnheader", { name: "Waited" })).toHaveClass("is-numeric");
    vi.restoreAllMocks();
  });
});
