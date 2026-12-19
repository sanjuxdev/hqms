import type { ReactNode } from "react";

import type { EntryStatus, TriageLevel } from "../../api/types";
import { cn } from "../../lib/cn";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("badge", tone !== "neutral" && `badge-${tone}`, className)}>{children}</span>
  );
}

const TRIAGE: Record<TriageLevel, { label: string; letter: string; className: string }> = {
  1: { label: "Emergency", letter: "E", className: "triage-badge--emergency" },
  2: { label: "Urgent", letter: "U", className: "triage-badge--urgent" },
  3: { label: "Routine", letter: "R", className: "triage-badge--routine" },
};

/**
 * Triage is never conveyed by colour alone: the badge always carries the
 * priority letter, the label, and the colour.
 */
export function TriageBadge({ level }: { level: TriageLevel }) {
  const meta = TRIAGE[level] ?? TRIAGE[3];
  return (
    <span className={cn("triage-badge", meta.className)} title={`Priority ${level}`}>
      <span className="triage-letter" aria-hidden="true">
        {meta.letter}
      </span>
      {meta.label}
    </span>
  );
}

const STATUS_LABEL: Record<EntryStatus, string> = {
  WAITING: "Waiting",
  CALLED: "Called",
  IN_SERVICE: "In service",
  COMPLETED: "Completed",
  NO_SHOW: "No-show",
  CANCELLED: "Cancelled",
};

export function StatusBadge({ status }: { status: EntryStatus }) {
  const key = status.toLowerCase();
  return (
    <span className={cn("status-badge", `status-badge--${key}`)}>
      <span className="status-dot" aria-hidden="true" />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}
