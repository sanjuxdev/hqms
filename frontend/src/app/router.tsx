import {
  Component,
  lazy,
  Suspense,
  useEffect,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";

import { Spinner } from "../design/primitives";
import { LoginPage } from "../features/auth/LoginPage";
import { AppShell } from "./AppShell";
import { NotFoundPage } from "./NotFoundPage";
import { ProtectedRoute } from "./ProtectedRoute";
import { RequireCapability } from "./RequireCapability";

const CHUNK_RELOAD_KEY = "hqms.chunkReloaded";

/** Retry failed dynamic route imports once by refreshing stale cached chunk hashes. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyRoute<T extends { default: ComponentType<any> }>(factory: () => Promise<T>) {
  return lazy(async () => {
    try {
      const mod = await factory();
      window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      return mod;
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      const isChunkError =
        msg.includes("dynamically imported module") ||
        msg.includes("Failed to fetch") ||
        msg.includes("Importing a module script failed");
      if (isChunkError && !window.sessionStorage.getItem(CHUNK_RELOAD_KEY)) {
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
        window.location.reload();
      }
      throw error;
    }
  });
}

class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || "Could not load this screen." };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error UI below offers a clean retry without breaking the running shell.
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="page-loading">
        <div className="card" style={{ maxWidth: 420, padding: "24px", textAlign: "center" }}>
          <h2 className="vita-serif" style={{ margin: "0 0 8px", fontSize: "1.6rem" }}>
            Page failed to open
          </h2>
          <p className="muted" style={{ fontSize: "var(--text-xs)", margin: "0 0 16px" }}>
            {this.state.message}
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => window.location.reload()}
          >
            Reload page
          </button>
        </div>
      </div>
    );
  }
}

const DashboardPage = lazy(() =>
  import("../features/dashboard/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
const QueuePage = lazy(() =>
  import("../features/queue/QueuePage").then((m) => ({ default: m.QueuePage })),
);
const DoctorConsolePage = lazy(() =>
  import("../features/console/DoctorConsolePage").then((m) => ({
    default: m.DoctorConsolePage,
  })),
);
const DoctorsPage = lazy(() =>
  import("../features/doctors/DoctorsPage").then((m) => ({ default: m.DoctorsPage })),
);
const LivePage = lazy(() =>
  import("../features/live/LivePage").then((m) => ({ default: m.LivePage })),
);
const AutomatedSimulationPage = lazyRoute(() =>
  import("../features/simulation/AutomatedSimulationPage").then((m) => ({
    default: m.AutomatedSimulationPage,
  })),
);
const AnalyticsPage = lazy(() =>
  import("../features/analytics/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage })),
);
const AuditPage = lazy(() =>
  import("../features/audit/AuditPage").then((m) => ({ default: m.AuditPage })),
);
const UsersPage = lazy(() =>
  import("../features/users/UsersPage").then((m) => ({ default: m.UsersPage })),
);
const SettingsPage = lazy(() =>
  import("../features/settings/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const DesignGallery = lazy(() =>
  import("../features/design/DesignGallery").then((m) => ({ default: m.DesignGallery })),
);
const PublicLandingPage = lazy(() =>
  import("../features/public/PublicLandingPage").then((m) => ({ default: m.PublicLandingPage })),
);
const AllSpecialistsPage = lazy(() =>
  import("../features/public/AllSpecialistsPage").then((m) => ({ default: m.AllSpecialistsPage })),
);
const ServicesPage = lazy(() =>
  import("../features/public/ServicesPage").then((m) => ({ default: m.ServicesPage })),
);
const PatientSignupPage = lazy(() =>
  import("../features/public/PatientSignupPage").then((m) => ({ default: m.PatientSignupPage })),
);
const PatientDashboardPage = lazy(() =>
  import("../features/patient/PatientDashboardPage").then((m) => ({
    default: m.PatientDashboardPage,
  })),
);
const BookAppointmentPage = lazy(() =>
  import("../features/patient/BookAppointmentPage").then((m) => ({
    default: m.BookAppointmentPage,
  })),
);
const TrackQueuePage = lazy(() =>
  import("../features/patient/TrackQueuePage").then((m) => ({ default: m.TrackQueuePage })),
);
const DisplayBoardPage = lazy(() =>
  import("../features/display/DisplayBoardPage").then((m) => ({ default: m.DisplayBoardPage })),
);
const GenerateTokenPage = lazy(() =>
  import("../features/queue/GenerateTokenPage").then((m) => ({ default: m.GenerateTokenPage })),
);
const DepartmentsPage = lazy(() =>
  import("../features/departments/DepartmentsPage").then((m) => ({ default: m.DepartmentsPage })),
);

function Lazy({ children }: { children: ReactNode }) {
  return (
    <RouteErrorBoundary>
      <Suspense
        fallback={
          <div className="page-loading">
            <Spinner label="Loading page…" />
          </div>
        }
      >
        {children}
      </Suspense>
    </RouteErrorBoundary>
  );
}

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) return;
    if (typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    }
  }, [pathname, hash]);
  return null;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route
          index
          element={
            <Lazy>
              <PublicLandingPage />
            </Lazy>
          }
        />
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/welcome"
          element={
            <Lazy>
              <PublicLandingPage />
            </Lazy>
          }
        />
        <Route
          path="/all-specialists"
          element={
            <Lazy>
              <AllSpecialistsPage />
            </Lazy>
          }
        />
        <Route
          path="/services"
          element={
            <Lazy>
              <ServicesPage />
            </Lazy>
          }
        />
        <Route
          path="/patient/signup"
          element={
            <Lazy>
              <PatientSignupPage />
            </Lazy>
          }
        />
        <Route
          path="/patient/dashboard"
          element={
            <Lazy>
              <PatientDashboardPage />
            </Lazy>
          }
        />
        <Route
          path="/patient/book-appointment"
          element={
            <Lazy>
              <BookAppointmentPage />
            </Lazy>
          }
        />
        <Route
          path="/patient/track-queue"
          element={
            <Lazy>
              <TrackQueuePage />
            </Lazy>
          }
        />
        <Route
          path="/display"
          element={
            <Lazy>
              <DisplayBoardPage />
            </Lazy>
          }
        />
        <Route
          path="/design"
          element={
            <Lazy>
              <DesignGallery />
            </Lazy>
          }
        />
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route
              path="/dashboard"
              element={
                <Lazy>
                  <DashboardPage />
                </Lazy>
              }
            />
            <Route
              path="/queue"
              element={
                <RequireCapability capability="queue:register">
                  <Lazy>
                    <QueuePage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/console"
              element={
                <Lazy>
                  <DoctorConsolePage />
                </Lazy>
              }
            />
            <Route
              path="/doctors"
              element={
                <RequireCapability capability="doctors:read">
                  <Lazy>
                    <DoctorsPage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/live"
              element={
                <Lazy>
                  <LivePage />
                </Lazy>
              }
            />
            <Route
              path="/simulation"
              element={
                <RequireCapability capability="simulation:use">
                  <Lazy>
                    <AutomatedSimulationPage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/departments"
              element={
                <RequireCapability capability="doctors:read">
                  <Lazy>
                    <DepartmentsPage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/admin/dashboard"
              element={
                <Lazy>
                  <DashboardPage />
                </Lazy>
              }
            />
            <Route
              path="/admin/queue"
              element={
                <RequireCapability capability="queue:register">
                  <Lazy>
                    <QueuePage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/admin/generate-token"
              element={
                <RequireCapability capability="queue:register">
                  <Lazy>
                    <GenerateTokenPage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/admin/doctors"
              element={
                <RequireCapability capability="doctors:read">
                  <Lazy>
                    <DoctorsPage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/admin/departments"
              element={
                <RequireCapability capability="doctors:read">
                  <Lazy>
                    <DepartmentsPage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/analytics"
              element={
                <RequireCapability capability="analytics:read">
                  <Lazy>
                    <AnalyticsPage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/audit"
              element={
                <RequireCapability capability="audit:read">
                  <Lazy>
                    <AuditPage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/users"
              element={
                <RequireCapability capability="users:manage">
                  <Lazy>
                    <UsersPage />
                  </Lazy>
                </RequireCapability>
              }
            />
            <Route
              path="/settings"
              element={
                <RequireCapability capability="settings:manage">
                  <Lazy>
                    <SettingsPage />
                  </Lazy>
                </RequireCapability>
              }
            />
          </Route>
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}
