import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { cn } from "../../lib/cn";
import { Button } from "./Button";

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Optional class applied to the modal/drawer panel for feature-specific styling. */
  className?: string;
}

function Overlay({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className,
  variant,
}: OverlayProps & { variant: "modal" | "drawer" }) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open) return null;

  const isDrawer = variant === "drawer";
  const panelClass = isDrawer ? "drawer" : "modal";
  const backdropClass = isDrawer ? "drawer-backdrop" : "modal-backdrop";

  return createPortal(
    <div
      className={backdropClass}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={cn(panelClass, className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className={isDrawer ? "drawer-header" : "modal-header"}>
          <div>
            <h2 id={titleId} className="modal-title">
              {title}
            </h2>
            {description ? <p className="modal-desc">{description}</p> : null}
          </div>
          <Button variant="ghost" size="sm" iconOnly aria-label="Close" onClick={onClose}>
            <X size={16} />
          </Button>
        </div>
        <div className={isDrawer ? "drawer-body" : "modal-body"}>{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function Modal(props: OverlayProps) {
  return <Overlay {...props} variant="modal" />;
}

export function Drawer(props: OverlayProps) {
  return <Overlay {...props} variant="drawer" />;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  tone = "danger",
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  tone?: "danger" | "primary";
  busy?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={tone === "danger" ? "danger" : "primary"} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
        This action is recorded in the audit log.
      </p>
    </Modal>
  );
}
