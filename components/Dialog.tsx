"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/** Native modal focus trapping, Escape support and restoration to the trigger. */
export default function Dialog({ title, children, onClose, variant = "standard" }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  variant?: "standard" | "drawer" | "viewer";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const modal = ref.current!;
    modal.showModal();
    const focus = modal.querySelector<HTMLElement>("[data-initial-focus]");
    focus?.focus({ preventScroll: true });
    return () => modal.close();
  }, []);
  return (
    <dialog ref={ref} className={`dialog ${variant}`} aria-modal="true"
      aria-labelledby={variant === "standard" ? titleId : undefined} aria-label={variant === "standard" ? undefined : title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="dialog-body">
        {variant === "standard" && (
          <div className="dialog-header">
            <h2 id={titleId}>{title}</h2>
            <button className="icon-button soft" type="button" onClick={onClose} aria-label="Fermer"><X size={19} /></button>
          </div>
        )}
        {children}
      </div>
    </dialog>
  );
}
