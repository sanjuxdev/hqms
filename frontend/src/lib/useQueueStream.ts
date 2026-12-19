import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

/**
 * Subscribe to the public privacy-safe SSE snapshot and invalidate live queries.
 *
 * The stream carries ticket codes and doctor labels only. Polling remains the
 * fallback: pages keep their refetchInterval so a dropped stream degrades to a
 * slower but correct view.
 */
export function useQueueStream(): "live" | "offline" {
  const queryClient = useQueryClient();
  const [state, setState] = useState<"live" | "offline">("offline");

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.EventSource === "undefined") {
      return;
    }
    const source = new EventSource("/api/stream");

    source.onopen = () => setState("live");
    source.onmessage = () => {
      setState("live");
      void queryClient.invalidateQueries({ queryKey: ["queue"] });
      void queryClient.invalidateQueries({ queryKey: ["doctors"] });
      void queryClient.invalidateQueries({ queryKey: ["snapshot"] });
    };
    source.onerror = () => setState("offline");

    return () => {
      source.close();
    };
  }, [queryClient]);

  return state;
}
