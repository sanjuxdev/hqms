import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource/instrument-serif/400.css";

import "./index.css";
import { AppRouter } from "./app/router";
import { AuthProvider } from "./auth/AuthProvider";
import { ToastProvider } from "./design/primitives";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 3_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element #root is missing");

document.documentElement.dataset.theme = "admin";

// Prevent browsers from starting native drag-ghost previews on links and images
// when a user holds down a navigation button or graphic and nudges the pointer.
document.addEventListener(
  "dragstart",
  (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[draggable='true']")) return;
    if (target.tagName === "IMG" || target.closest("a, img, button, .btn")) {
      event.preventDefault();
    }
  },
  { capture: true },
);

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
