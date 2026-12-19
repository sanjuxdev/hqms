import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Boxes,
  Building2,
  ChevronDown,
  Stethoscope as ConsoleIcon,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  KeyRound,
  Menu,
  ScrollText,
  Settings,
  Stethoscope,
  Ticket,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useAuth } from "../auth/AuthProvider";
import { ChangePasswordDialog } from "../features/auth/ChangePasswordDialog";
import { AutoSimProvider } from "../features/simulation/AutoSimProvider";
import { Button, ProfileAvatar } from "../design/primitives";
import { BackToTopButton } from "../design/primitives/BackToTopButton";
import { cn } from "../lib/cn";
import { ROLE_LABEL, type Capability, type Role } from "../lib/permissions";
import { useQueueStream } from "../lib/useQueueStream";
import { SKETCHES } from "../features/public/sketches";

interface NavEntry {
  to: string;
  label: string;
  icon: LucideIcon;
  capability: Capability;
  end?: boolean;
  roles?: Role[];
}

interface NavGroup {
  label: string;
  items: NavEntry[];
}

const NAV: NavGroup[] = [
  {
    label: "Operations",
    items: [
      { to: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard, capability: "queue:read", end: true },
      {
        to: "/console",
        label: "Doctor console",
        icon: ConsoleIcon,
        capability: "queue:call",
        roles: ["DOCTOR"],
      },
      {
        to: "/queue",
        label: "Live queue",
        icon: ListOrdered,
        capability: "queue:register",
        roles: ["ADMIN", "RECEPTIONIST"],
      },
      { to: "/doctors", label: "Doctors", icon: Stethoscope, capability: "doctors:read" },
      { to: "/departments", label: "Departments", icon: Building2, capability: "doctors:read" },
      {
        to: "/admin/generate-token",
        label: "Generate Token",
        icon: Ticket,
        capability: "queue:register",
      },
      { to: "/live", label: "Live 3D", icon: Boxes, capability: "queue:read" },
      {
        to: "/simulation",
        label: "Automated Simulation",
        icon: Activity,
        capability: "simulation:use",
        roles: ["ADMIN"],
      },
    ],
  },
  {
    label: "Insights",
    items: [
      { to: "/analytics", label: "Analytics", icon: BarChart3, capability: "analytics:read" },
      { to: "/audit", label: "Audit log", icon: ScrollText, capability: "audit:read" },
    ],
  },
  {
    label: "Administration",
    items: [
      { to: "/users", label: "Users & roles", icon: Users, capability: "users:manage" },
      { to: "/settings", label: "Settings", icon: Settings, capability: "settings:manage" },
    ],
  },
];

/** Every staff surface uses the light editorial clinic theme. */
const THEME = "admin" as const;
const HOSPITAL_NAME = import.meta.env.VITE_APP_NAME || "Vita Healthcare";

function titleForPath(pathname: string): string {
  if (pathname === "/" || pathname === "/admin/dashboard" || pathname === "/dashboard") {
    return "Operations dashboard";
  }
  if (pathname.startsWith("/console")) return "Doctor console";
  const match = NAV.flatMap((group) => group.items).find(
    (item) => item.to !== "/" && pathname.startsWith(item.to),
  );
  return match?.label ?? "HQMS";
}

export function AppShell() {
  const { user, signOut, has } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useQueueStream();
  const theme = THEME;

  useEffect(() => {
    setSidebarOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [userMenuOpen]);

  const VIEWER_ORDER: Record<string, number> = { "/live": 0, "/admin/dashboard": 1, "/doctors": 2 };
  const groups = NAV.map((group) => {
    const items = group.items.filter(
      (item) =>
        has(item.capability) && (!item.roles || (user ? item.roles.includes(user.role) : false)),
    );
    if (user?.role === "VIEWER" && group.label === "Operations") {
      items.sort((a, b) => (VIEWER_ORDER[a.to] ?? 99) - (VIEWER_ORDER[b.to] ?? 99));
    }
    return { ...group, items };
  }).filter((group) => group.items.length > 0);

  return (
    <div className="app-shell" data-theme={theme}>
      <aside id="sidebar" className={cn("sidebar", sidebarOpen && "is-open")}>
        <Link to="/" className="sidebar-brand" style={{ textDecoration: "none", color: "inherit" }}>
          <span className="brand-copy">
            <span className="brand-name brand-wordmark">{HOSPITAL_NAME}</span>
            <span className="brand-meta">Queue Management</span>
          </span>
        </Link>

        <nav aria-label="Primary" className="stack" style={{ gap: "var(--space-5)" }}>
          {groups.map((group) => (
            <div className="nav-group" key={group.label}>
              <span className="nav-label">{group.label}</span>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => cn("nav-item", isActive && "is-active")}
                  >
                    <Icon size={17} aria-hidden="true" />
                    {item.label}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-crest">
            <img src={SKETCHES.womanProfileBust} alt="" aria-hidden="true" />
            <div className="stack" style={{ gap: 2 }}>
              <strong className="brand-wordmark" style={{ fontSize: "var(--text-base)" }}>
                {HOSPITAL_NAME}
              </strong>
              <span className="muted" style={{ fontSize: "var(--text-2xs)" }}>
                hospital queue management system
              </span>
            </div>
          </div>
        </div>
      </aside>

      {sidebarOpen ? (
        <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
      ) : null}

      <div className="shell-main">
        <header className="topbar">
          <div className="topbar-left">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              className="nav-toggle"
              aria-label="Open navigation"
              aria-expanded={sidebarOpen}
              aria-controls="sidebar"
              onClick={() => setSidebarOpen((open) => !open)}
            >
              {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
            </Button>
            <div className="topbar-title">
              <span className="topbar-crumb">{HOSPITAL_NAME}</span>
              <span className="topbar-sep" aria-hidden="true">/</span>
              <span className="topbar-heading">{titleForPath(location.pathname)}</span>
            </div>
          </div>

          <div className="topbar-actions">
            <div className="user-menu" ref={menuRef}>
              <button
                type="button"
                className="user-button"
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                onClick={() => setUserMenuOpen((open) => !open)}
              >
                <ProfileAvatar
                  src={user?.avatar_url}
                  name={user?.username ?? "Staff"}
                  role={user?.role}
                  size={34}
                />
                <span className="user-meta">
                  <span className="user-name">{user?.username ?? "Signed out"}</span>
                  <span className="user-role">{user ? ROLE_LABEL[user.role] : "—"}</span>
                </span>
                <ChevronDown
                  size={15}
                  aria-hidden="true"
                  className={cn("user-chevron", userMenuOpen && "is-open")}
                />
              </button>
              {userMenuOpen ? (
                <div className="user-menu-panel" role="menu">
                  <button
                    type="button"
                    className="user-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setPasswordOpen(true);
                    }}
                  >
                    <KeyRound size={15} aria-hidden="true" /> Change password
                  </button>
                  {has("settings:manage") ? (
                    <button
                      type="button"
                      className="user-menu-item"
                      role="menuitem"
                      onClick={() => navigate("/settings")}
                    >
                      <Settings size={15} aria-hidden="true" /> Preferences
                    </button>
                  ) : null}
                  <div className="user-menu-sep" />
                  <button
                    type="button"
                    className="user-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      void signOut(() => navigate("/welcome", { replace: true }));
                    }}
                  >
                    <LogOut size={15} aria-hidden="true" /> Sign out
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <main className="main" id="main">
          <AutoSimProvider>
            <Outlet />
          </AutoSimProvider>
        </main>

        <footer className="app-shell-footer">
          <div className="app-shell-footer-brand">
            <span className="app-shell-footer-name">{HOSPITAL_NAME}</span>
            <span>© {new Date().getFullYear()} Vita Clinic · hospital queue management system</span>
          </div>
          <nav className="app-shell-footer-links" aria-label="Footer navigation">
            <Link to="/">Welcome</Link>
            <Link to="/services">Services</Link>
            <Link to="/all-specialists">Specialists</Link>
            <Link to="/display">Display Board</Link>
            <Link to="/patient/dashboard">Patient Portal</Link>
          </nav>
          <img
            src={SKETCHES.vaidyaKalasha}
            alt=""
            aria-hidden="true"
            className="app-shell-footer-sketch"
          />
        </footer>
      </div>
      <ChangePasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
      <BackToTopButton />
    </div>
  );
}
