import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "../../lib/cn";

export function Card({
  className,
  accent = false,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { accent?: boolean }) {
  return <div className={cn("card", accent && "card-accent", className)} {...rest} />;
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("card-header", className)}>
      <div className="stack" style={{ gap: 2 }}>
        <h2 className="card-title">{title}</h2>
        {description ? <p className="muted" style={{ fontSize: "var(--text-xs)" }}>{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function CardBody({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("card-body", className)} {...rest} />;
}
