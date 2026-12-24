import { readdirSync } from "node:fs";
import path from "node:path";

export const SRC = path.resolve(__dirname, "../../../src");
export const API = path.join(SRC, "app/api");
export const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** `app/api` 下所有路由模組，以 `/` 分隔的相對路徑表示。 */
export const ROUTE_FILES = readdirSync(API, { recursive: true, encoding: "utf8" })
  .map((file) => file.split(path.sep).join("/"))
  .filter((file) => /(^|\/)route\.(ts|tsx|js)$/.test(file));

/** 不需後台同源檢查的公開寫入端點；新增項目必須附理由。 */
export const PUBLIC_WRITES: Record<string, string> = {
  "analytics/views/route.ts POST": "訪客瀏覽統計，不使用登入身分",
  "auth/[...nextauth]/route.ts POST": "NextAuth 自行檢查 CSRF token",
  "contact/route.ts POST": "訪客送出合作聯絡，以 CAPTCHA 與限流保護",
  "cron/publish-scheduled/route.ts POST": "排程器以 CRON_SECRET 驗證，沒有 Origin",
  "newsletter/confirm/route.ts POST": "訂閱者以信件內的憑證確認",
  "newsletter/manage-request/route.ts POST": "訪客索取管理連結，以 CAPTCHA 與限流保護",
  "newsletter/subscribe/route.ts POST": "訪客訂閱，以 CAPTCHA 與限流保護",
  "newsletter/unsubscribe/route.ts POST": "郵件用戶端一鍵退訂，以憑證驗證",
};
