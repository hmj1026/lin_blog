"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

type AdminDialogProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
  /** drawer 為靠右、滿高的側欄，適合查看單筆明細。 */
  size?: "small" | "medium" | "large" | "drawer";
  dismissible?: boolean;
};

const widths = { small: "max-w-md", medium: "max-w-4xl", large: "max-w-6xl", drawer: "max-w-xl" };
const CENTERED = "m-auto! max-h-[90dvh] w-[calc(100%-2rem)] admin-card";
const DRAWER = "m-0! ml-auto! h-dvh max-h-dvh w-full border-l border-line bg-surface";

export function AdminDialog({
  open, title, onClose, children, actions, size = "small", dismissible = true,
}: AdminDialogProps) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      // React 會先移除 dialog 再執行這裡，瀏覽器因此不會還原焦點。
      if (document.activeElement === document.body && trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      aria-describedby={size === "small" ? id + "-description" : undefined}
      {...{ closedby: !dismissible ? "none" : size === "small" ? "closerequest" : "any" }}
      onCancel={event => {
        // 對話框內檔案欄位取消選檔的 cancel 事件也會冒泡到這裡
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (dismissible) onClose();
      }}
      className={`${size === "drawer" ? DRAWER : CENTERED} p-0 text-primary shadow-soft ${widths[size]}`}
    >
      <div className={size === "small" ? "p-6" : `flex flex-col ${size === "drawer" ? "h-full" : "max-h-[89dvh]"}`}>
        <div className={size === "small" ? "" : `flex ${size === "drawer" ? "items-start [&>button]:shrink-0" : "flex-wrap items-center"} justify-between gap-2 border-b border-line px-4 py-3`}>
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
