"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmationDialog } from "./confirmation-dialog";

/** 儲存會移除格式而暫停自動儲存時的說明。 */
export const STRIPPED_WARNING = "內容含有不支援的格式，儲存時會移除，因此已暫停自動儲存。要保留格式，請切換為「原始 HTML」。";

/** 一般模式儲存會移除格式時，先取得使用者同意。 */
export function useStripSaveConfirmation() {
  const [open, setOpen] = useState(false);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);

  const answer = useCallback((confirmed: boolean) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setOpen(false);
  }, []);

  // 元件卸載時結束未回答的等待。
  useEffect(() => () => answer(false), [answer]);

  /** 等待回答期間的重複呼叫直接視為未確認。 */
  function ask() {
    if (resolveRef.current) return Promise.resolve(false);
    setReturnFocus(document.activeElement as HTMLElement | null);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve;
    });
  }

  const dialog = (
    <ConfirmationDialog
      open={open}
      title="移除格式並儲存？"
      description="儲存時會移除不支援的格式（例如 <div>、style 樣式），移除後無法復原。要保留格式，請取消並切換為「原始 HTML」。"
      confirmLabel="移除格式並儲存"
      returnFocus={returnFocus}
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  );

  return { ask, dialog };
}
