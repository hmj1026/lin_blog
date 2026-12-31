"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmationDialog } from "./confirmation-dialog";

export const brandMentionWarning = {
  title: "內容含有未公開的品牌名稱",
  description: (places: string[]) => `以下位置出現品牌名稱：${places.join("、")}。發布後訪客看得到。`,
};

/** 發布內容出現未公開的品牌名稱時，指出位置並取得確認。 */
export function useBrandMentionConfirmation() {
  const [places, setPlaces] = useState<string[] | null>(null);
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);

  const answer = useCallback((confirmed: boolean) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setPlaces(null);
  }, []);

  // 元件卸載時結束未回答的等待
  useEffect(() => () => answer(false), [answer]);

  /** 等待回答期間的重複呼叫直接視為未確認。 */
  function ask(found: string[]) {
    if (resolveRef.current) return Promise.resolve(false);
    setPlaces(found);
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve;
    });
  }

  const dialog = (
    <ConfirmationDialog
      open={places !== null}
      title={brandMentionWarning.title}
      description={brandMentionWarning.description(places ?? [])}
      confirmLabel="仍要發布"
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  );

  return { ask, dialog };
}
