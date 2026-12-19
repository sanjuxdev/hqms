import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "../auth/AuthProvider";
import { Spinner } from "../design/primitives";

export function ProtectedRoute() {
  const { status, signingOut } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return (
      <div className="page-loading">
        <Spinner label="Checking your session…" />
      </div>
    );
  }

  if (signingOut) {
    return <Outlet />;
  }

  if (status === "anonymous") {
    return <Navigate to="/welcome?patient=signin" replace state={{ from: location.pathname }} />;
  }

  return <Outlet />;
}
