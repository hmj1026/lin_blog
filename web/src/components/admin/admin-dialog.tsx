"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

type AdminDialogProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
  size?: "small" | "medium" | "large";
  dismissible?: boolean;
};

const widths = { small: "max-w-md", medium: "max-w-4xl", large: "max-w-6xl" };

export function AdminDialog({
  open, title, onClose, children, actions, size = "small", dismissible = true,
}: AdminDialogProps) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      aria-describedby={size === "small" ? id + "-description" : undefined}
      {...{ closedby: !dismissible ? "none" : size === "small" ? "closerequest" : "any" }}
      onCancel={event => {
        event.preventDefault();
        if (dismissible) onClose();
      }}
      className={`!m-auto max-h-[90dvh] w-[calc(100%-2rem)] rounded-2xl border border-line bg-white p-0 text-primary shadow-soft ${widths[size]}`}
    >
      <div className={size === "small" ? "p-6" : "flex max-h-[89dvh] flex-col"}>
        <div className={size === "small" ? "" : "flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3"}>
          <h1 id={id} className="break-all text-lg font-semibold">{title}</h1>
          {size !== "small" && actions}
        </div>
        {size === "small" ? (
          <>
            <div id={id + "-description"}>{children}</div>
            {actions}
          </>
        ) : children}
      </div>
    </dialog>
  );
}
