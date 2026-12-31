"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmationDialog } from "./confirmation-dialog";

/**
 * 表單有未儲存內容時，在離開前提醒。
 *
 * 關閉或重新整理分頁由瀏覽器的 beforeunload 提醒；App Router 的站內連結不會觸發它，
 * 因此以 capture 階段攔截同站連結，改用確認對話框。呼叫端須渲染 `dialog`。
 */
export function useUnsavedChanges(dirty: boolean) {
  const router = useRouter();
  const [pending, setPending] = useState<{ title?: string; label: string; description: string; run: () => void } | null>(null);
  const bypassRef = useRef(false);

  /** 要求離開到指定位置，先詢問。 */
  const requestLeave = useCallback((target: string) => setPending({
    label: "仍要離開",
    description: "離開後可能遺失尚未安全保存的內容。",
    run: () => router.push(target as Parameters<typeof router.push>[0]),
  }), [router]);

  useEffect(() => {
    if (!dirty) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (bypassRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    }
    function handleClickCapture(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as HTMLElement | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href") ?? "";
      if (anchor.target === "_blank" || anchor.hasAttribute("download") || href.startsWith("#")) return;
      const url = new URL(anchor.href, window.location.href);
      // 跨站導覽會整頁卸載，由 beforeunload 提醒。
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      requestLeave(url.pathname + url.search + url.hash);
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("click", handleClickCapture, true);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("click", handleClickCapture, true);
    };
  }, [dirty, requestLeave]);

  /** 使用者已同意放棄變更時整頁重新載入，不再由瀏覽器詢問一次。 */
  function reloadDiscardingChanges() {
    bypassRef.current = true;
    window.location.reload();
  }

  function requestReload(label: string, description: string, title?: string) {
    if (!dirty) return reloadDiscardingChanges();
    setPending({ title, label, description, run: reloadDiscardingChanges });
  }

  function runPending() {
    setPending(null);
    pending?.run();
  }

  return {
    requestLeave,
    /** 取消編輯前先詢問，確認後才還原為上次儲存的內容。 */
    requestDiscard(run: () => void) {
      setPending({ label: "放棄變更", description: "將還原為上次儲存的內容，尚未儲存的輸入會遺失。", run });
    },
    reloadDiscardingChanges,
    /** 重新載入；有未儲存的輸入時先詢問。 */
    requestReload: () => requestReload("重新載入", "重新載入會遺失尚未儲存的輸入，請先複製需要保留的內容。"),
    /** 內容已被其他人更新時載入對方的版本；action 是觸發按鈕的文字，確認框的標題與按鈕沿用。 */
    requestReloadLatest: (action: string) =>
      requestReload(action, "會載入對方更新後的版本，你尚未儲存的輸入會遺失，請先複製需要保留的內容。", action),
    dialog: (
      <ConfirmationDialog
        open={pending !== null}
        title={pending?.title ?? "尚有未儲存變更"}
        description={pending?.description ?? ""}
        confirmLabel={pending?.label}
        onConfirm={runPending}
        onCancel={() => setPending(null)}
      />
    ),
  };
}
