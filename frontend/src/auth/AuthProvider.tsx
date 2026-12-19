import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { api, hasSessionCookie, type LoginPayload } from "../api/client";
import type { AuthUser } from "../api/types";
import { can, type Capability } from "../lib/permissions";

type AuthStatus = "loading" | "authenticated" | "anonymous";

interface AuthContextValue {
  user: AuthUser | null;
  status: AuthStatus;
  signingOut: boolean;
  sessionExpired: boolean;
  signIn: (payload: LoginPayload) => Promise<AuthUser>;
  signOut: (onSignedOut?: () => void) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  clearSessionExpired: () => void;
  refresh: () => Promise<void>;
  has: (capability: Capability) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [signingOut, setSigningOut] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);

  const refresh = useCallback(async () => {
    // Anonymous visitors have no CSRF cookie, so probing /auth/me would only
    // produce a harmless 401 in the browser console. A missing cookie means
    // there is no server session to restore.
    if (!hasSessionCookie()) {
      setUser(null);
      setStatus("anonymous");
      setSessionExpired(false);
      return;
    }
    try {
      const me = await api.me();
      setUser(me);
      setStatus("authenticated");
      setSessionExpired(false);
    } catch {
      setUser(null);
      setStatus("anonymous");
      setSessionExpired(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      setStatus("anonymous");
      setSessionExpired(true);
    };
    window.addEventListener("hqms:unauthorized", onUnauthorized);
    return () => window.removeEventListener("hqms:unauthorized", onUnauthorized);
  }, []);

  const signIn = useCallback(async (payload: LoginPayload) => {
    const me = await api.login(payload);
    setUser(me);
    setSessionExpired(false);
    setStatus("authenticated");
    return me;
  }, []);

  const signOut = useCallback(async (onSignedOut?: () => void) => {
    setSigningOut(true);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const minWait = new Promise((resolve) => window.setTimeout(resolve, reduced ? 280 : 1900));
    try {
      await Promise.all([api.logout().catch(() => {}), minWait]);
    } finally {
      // Navigate to the clean welcome page BEFORE flipping status to anonymous
      // so ProtectedRoute never intercepts and redirects to ?patient=signin.
      onSignedOut?.();
      setUser(null);
      setSessionExpired(false);
      setStatus("anonymous");
      window.setTimeout(() => setSigningOut(false), reduced ? 100 : 480);
    }
  }, []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      await api.changePassword(currentPassword, newPassword);
    },
    [],
  );

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  const has = useCallback((capability: Capability) => can(user?.role, capability), [user?.role]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      signingOut,
      sessionExpired,
      signIn,
      signOut,
      changePassword,
      clearSessionExpired,
      refresh,
      has,
    }),
    [
      user,
      status,
      signingOut,
      sessionExpired,
      signIn,
      signOut,
      changePassword,
      clearSessionExpired,
      refresh,
      has,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {signingOut ? (
        <div className="signout-curtain" role="status" aria-live="polite">
          <div className="signout-curtain-card">
            <div className="signout-ring-wrap" aria-hidden="true">
              <svg viewBox="0 0 64 64" className="signout-ring-svg">
                <circle cx="32" cy="32" r="28" className="signout-ring-track" />
                <circle cx="32" cy="32" r="28" className="signout-ring-draw" />
                <path d="M21 33l7 7 15-16" className="signout-check-draw" />
              </svg>
            </div>
            <p className="signout-brand">Vita HealthCare</p>
            <h2 className="signout-title">Signing you out safely</h2>
            <p className="signout-copy">Returning to the welcome page…</p>
            <div className="signout-bar" aria-hidden="true">
              <span />
            </div>
          </div>
        </div>
      ) : null}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
