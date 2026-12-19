import type { ReactNode } from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";

import { cn } from "../../lib/cn";
import { Button } from "./Button";

export type BannerTone = "info" | "success" | "warning" | "error";

export function Banner({
  tone = "info",
  children,
  className,
}: {
  tone?: BannerTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("banner", `banner--${tone}`, className)} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon" aria-hidden="true">
        {icon ?? <Inbox size={22} />}
      </div>
      <p className="empty-title">{title}</p>
      {description ? <p className="empty-desc">{description}</p> : null}
      {action}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  description,
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="error-state" role="alert">
      <div className="error-icon" aria-hidden="true">
        <AlertTriangle size={22} />
      </div>
      <p className="error-title">{title}</p>
      {description ? <p className="error-desc">{description}</p> : null}
      {onRetry ? (
        <Button variant="secondary" size="sm" leadingIcon={<RefreshCw size={14} />} onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function Skeleton({
  width = "100%",
  height = 16,
  className,
}: {
  width?: number | string;
  height?: number | string;
  className?: string;
}) {
  return (
    <span
      className={cn("skeleton", className)}
      aria-hidden="true"
      style={{ display: "block", width, height }}
    />
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="row" role="status">
      <span className="spinner" aria-hidden="true" />
      {label ? <span className="muted">{label}</span> : <span className="sr-only">Loading</span>}
    </span>
  );
}

export type ConnectionState = "live" | "offline" | "sim";

export function ConnectionStatus({ state }: { state: ConnectionState }) {
  const label = state === "live" ? "Live" : state === "sim" ? "Simulation" : "Offline";
  return (
    <span className={cn("connection", `is-${state}`)}>
      <span className="connection-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
