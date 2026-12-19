import type { ReactNode } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";

import { cn } from "../../lib/cn";

export function StatCard({
  label,
  value,
  hint,
  icon,
  delta,
  deltaDirection = "up",
  accent = false,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  delta?: string;
  deltaDirection?: "up" | "down";
  accent?: boolean;
}) {
  const DeltaIcon = deltaDirection === "up" ? TrendingUp : TrendingDown;
  return (
    <article className={cn("stat-card", accent && "card-accent")}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {icon ? (
          <span className="stat-icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}
      </div>
      <strong className="stat-value">{value}</strong>
      <div className="stat-foot">
        {delta ? (
          <span className={cn("stat-delta", deltaDirection === "up" ? "is-up" : "is-down")}>
            <DeltaIcon size={13} aria-hidden="true" />
            {delta}
          </span>
        ) : null}
        {hint ? <span>{hint}</span> : null}
      </div>
    </article>
  );
}
