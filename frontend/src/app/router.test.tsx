import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, api } from "../api/client";
import { AuthProvider } from "../auth/AuthProvider";
import { ToastProvider } from "../design/primitives";
import { AppRouter } from "./router";

function renderAppAt(path: string) {
  window.history.pushState({}, "", path);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("AppRouter startup flow", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, "me").mockRejectedValue(
      new ApiError("Sign in to continue", 401, "UNAUTHENTICATED"),
    );
    vi.spyOn(api, "demoAccounts").mockRejectedValue(new Error("unavailable"));
    vi.spyOn(api, "doctorDirectory").mockResolvedValue([]);
  });

  it("starts on the welcome page at / without redirecting to /login", async () => {
    renderAppAt("/");

    expect(
      await screen.findByRole("heading", { name: "Your health — our priority." }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("redirects anonymous visits to protected routes back to the welcome page sign-in", async () => {
    renderAppAt("/admin/dashboard");

    expect(
      await screen.findByRole("heading", { name: "Your health — our priority." }),
    ).toBeInTheDocument();
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/welcome");
  });

  it("omits staff login links on /patient/book-appointment", async () => {
    renderAppAt("/patient/book-appointment");

    expect(
      await screen.findByRole("heading", { name: "Book Appointment" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /staff/i })).not.toBeInTheDocument();
  });
});
