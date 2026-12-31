"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmationDialog } from "./confirmation-dialog";

/** 內容會被剝除格式而暫停自動儲存時的說明。 */
export const STRIPPED_WARNING = "偵測到會被剝除的區塊結構或 inline 樣式，已暫停自動儲存；請手動儲存或改用原始 HTML 模式。";

/** 一般模式儲存會剝除格式時，先取得使用者同意。 */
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
      title="以一般模式儲存？"
      description="一般模式將不可逆地剝除區塊結構與 inline 樣式（<div>/style=/<style>）。確定要以一般模式儲存嗎？改用「原始 HTML 模式」可保留樣式。"
      confirmLabel="仍要儲存"
      returnFocus={returnFocus}
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  );

  return { ask, dialog };
}
