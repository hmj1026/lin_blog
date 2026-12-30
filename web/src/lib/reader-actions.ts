import { logger } from "@/lib/logger";
import { isStaffBrowser } from "@/lib/tracking-marker";

/** 送到 GA4 與 GTM 的讀者行動；名稱要與 GA4 標記的重要事件一致。事件不帶任何參數，避免夾帶個資。 */
export type ReaderAction = "contact_submitted" | "newsletter_requested";

declare global {
  interface Window {
    gtag?: (command: "event", name: string) => void;
  }
}

/** 不載入追蹤的頁面（如 /contact）發生的行動，留到同一分頁下一個載入追蹤的頁面送出；只存事件名稱。 */
const WAITING_KEY = "lin-blog:reader-actions";
type Destinations = { ga: boolean; gtm: boolean };
let destinations: Destinations | undefined;

function dispatch(action: ReaderAction, targets: Destinations): void {
  if (targets.ga) window.gtag?.("event", action);
  // GA4 與 GTM 共用 dataLayer，加上前綴避免 GTM 的同名觸發條件執行兩次。
  if (targets.gtm) (window.dataLayer ??= []).push({ event: `reader.${action}` });
}

/** 瀏覽器可能停用儲存空間；此時放棄計算，不影響讀者操作。 */
function withStorage<T>(operation: (storage: Storage) => T): T | undefined {
  try {
    return operation(window.sessionStorage);
  } catch (error) {
    logger.warn("reader_actions.storage_unavailable", { code: error instanceof Error ? error.name : "UNKNOWN" });
  }
}

export function sendReaderAction(action: ReaderAction): void {
  if (isStaffBrowser()) return;
  if (destinations) return dispatch(action, destinations);
  withStorage((storage) => storage.setItem(WAITING_KEY, [storage.getItem(WAITING_KEY), action].filter(Boolean).join(",")));
}

/** 追蹤元件完成設定後呼叫，並送出等待中的行動；設定前送出的事件會被 GA4 捨棄。 */
export function startReaderActions(targets: Destinations): void {
  if (isStaffBrowser()) return;
  destinations = targets;
  const waiting = withStorage((storage) => {
    const value = storage.getItem(WAITING_KEY);
    storage.removeItem(WAITING_KEY);
    return value;
  });
  for (const action of waiting?.split(",") ?? []) {
    if (action === "contact_submitted" || action === "newsletter_requested") dispatch(action, targets);
  }
}
