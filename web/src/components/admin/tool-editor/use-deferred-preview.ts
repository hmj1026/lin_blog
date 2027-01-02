import { useEffect, useEffectEvent, useRef } from "react";
import type { Draft } from "../use-draft";

const FAILED = "儲存沒有成功，預覽未開啟。請先處理儲存問題。";

/** 預覽讀的是已儲存的內容：等畫面上的輸入存好才把分頁導向預覽。 */
export function useDeferredPreview(draft: Draft, href: string, onError: (message: string) => void) {
  const pending = useRef<Window | null>(null);

  /** 仍開著、等待儲存完成的分頁。 */
  function waiting() {
    if (pending.current?.closed) pending.current = null;
    return pending.current;
  }

  function open(tab: Window) {
    pending.current = null;
    tab.location.href = href;
  }

  const settle = useEffectEvent(() => {
    const tab = waiting();
    if (!tab || draft.busy) return;
    if (!draft.dirty) return open(tab);
    if (draft.failure || draft.conflict || draft.unavailable) {
      pending.current = null;
      tab.document.body.textContent = FAILED;
      return onError(FAILED);
    }
    // 儲存期間又有輸入
    void draft.save();
  });
  useEffect(() => {
    settle();
  }, [draft.busy, draft.dirty, draft.failure, draft.conflict, draft.unavailable]);

  // 離開編輯頁後不會再導向，空白分頁不留著
  const abandon = useEffectEvent(() => waiting()?.close());
  useEffect(() => () => { abandon(); }, []);

  return () => {
    const current = waiting();
    if (current) return current.focus();
    // 儲存後才開啟會被瀏覽器當成彈出視窗擋下，先開空白分頁
    const tab = window.open("", "_blank");
    if (!tab) return onError("瀏覽器擋下了預覽分頁，請允許彈出視窗後再試");
    tab.opener = null;
    if (!draft.dirty && !draft.busy) return open(tab);
    tab.document.body.textContent = "正在儲存，完成後開啟預覽…";
    pending.current = tab;
    void draft.save();
  };
}
