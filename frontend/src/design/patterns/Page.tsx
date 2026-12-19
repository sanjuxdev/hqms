import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";

import { sketchForPath } from "../../features/public/sketches";
import { cn } from "../../lib/cn";

export function Page({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("page", className)}>{children}</div>;
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  illustration,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  illustration?: string;
}) {
  const { pathname } = useLocation();
  const sketch = illustration ?? sketchForPath(pathname);

  return (
    <header className="page-header">
      <div className="page-heading">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-subtitle">{subtitle}</p> : null}
        {actions ? <div className="page-actions">{actions}</div> : null}
      </div>
      <div className="page-header-visual" aria-hidden="true">
        <img src={sketch} alt="" className="page-header-sketch" />
      </div>
    </header>
  );
}
