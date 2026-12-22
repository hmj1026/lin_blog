import { startTransition, useState } from "react";

/** 回傳由測試決定完成時機的 API 回應，用來觀察請求進行中的畫面。 */
export function pendingResponse() {
  let settle!: (value: unknown) => void;
  const promise = new Promise<unknown>((resolve) => {
    settle = resolve;
  });
  return {
    promise,
    succeed: (data: unknown) => settle({ ok: true, json: async () => ({ success: true, data }) }),
    fail: (message: string) => settle({ ok: false, json: async () => ({ success: false, message }) }),
  };
}

/** 以 transition 更新畫面，與 App Router 換頁的排程方式相同。 */
export function NavigationProbe() {
  const [page, setPage] = useState("目前頁面");
  return (
    <button type="button" onClick={() => startTransition(() => setPage("下一頁"))}>
      {page}
    </button>
  );
}
