import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";

import { useAuth } from "../auth/AuthProvider";
import { homePathFor, type Capability } from "../lib/permissions";

/** Client-side capability gate. FastAPI still enforces every request. */
export function RequireCapability({
  capability,
  children,
}: {
  capability: Capability;
  children: ReactNode;
}) {
  const { has, user } = useAuth();
  if (!has(capability)) {
    return <Navigate to={user ? homePathFor(user.role) : "/welcome"} replace />;
  }
  return <>{children}</>;
}
