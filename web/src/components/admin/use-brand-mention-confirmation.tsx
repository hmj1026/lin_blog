"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmationDialog } from "./confirmation-dialog";

type Warning = { title: string; description: string };

/** 發布不公開客戶名稱的案例前取得確認。 */
export function useBrandMentionConfirmation() {
  const [warning, setWarning] = useState<Warning | null>(null);
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);

  const answer = useCallback((confirmed: boolean) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setWarning(null);
  }, []);

  // 元件卸載時結束未回答的等待
  useEffect(() => () => answer(false), [answer]);

  /** 等待回答期間的重複呼叫直接視為未確認。 */
  function ask(next: Warning) {
    if (resolveRef.current) return Promise.resolve(false);
    setWarning(next);
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve;
    });
  }

  const dialog = (
    <ConfirmationDialog
      open={warning !== null}
      title={warning?.title ?? ""}
      description={warning?.description ?? ""}
      confirmLabel="仍要發布"
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  );

  return { ask, dialog };
}
