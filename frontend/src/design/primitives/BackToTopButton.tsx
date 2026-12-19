import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";

/**
 * Floating editorial Back-to-Top button mounted globally across staff & public shells.
 * Tracks both window scroll and inner scrollable containers, respecting reduced motion.
 */
export function BackToTopButton({ threshold = 220 }: { threshold?: number }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const checkScroll = (target?: EventTarget | null) => {
      const winY = window.scrollY || document.documentElement.scrollTop || 0;
      const elY =
        target instanceof HTMLElement && typeof target.scrollTop === "number"
          ? target.scrollTop
          : 0;
      setVisible(winY > threshold || elY > threshold);
    };

    const onScroll = (event: Event) => checkScroll(event.target);
    checkScroll();
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", onScroll, { capture: true });
  }, [threshold]);

  const scrollToTop = () => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduced ? "auto" : "smooth";
    window.scrollTo({ top: 0, behavior });
    document.querySelectorAll<HTMLElement>(".app-shell, .app-main, .main, .content").forEach((el) => {
      if (el.scrollTop > 0) {
        el.scrollTo({ top: 0, behavior });
      }
    });
  };

  if (!visible) return null;

  return (
    <button
      type="button"
      className="back-to-top"
      aria-label="Scroll to top"
      title="Back to top"
      onClick={scrollToTop}
    >
      <ArrowUp size={18} aria-hidden="true" />
    </button>
  );
}
