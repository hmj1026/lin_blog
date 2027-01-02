import { defineConfig } from "@playwright/test";
import base, { PREPARE_DATABASE, preload } from "./playwright.config";
import { NEWSLETTER_CAPTURE_PATH } from "./tests/e2e/helpers/newsletter-mail";
import { DEV_SERVER } from "./tests/e2e/helpers/tags";

const server = Array.isArray(base.webServer) ? base.webServer[0] : base.webServer;
if (!server) throw new Error("開發模式 E2E 需要主 Playwright webServer 設定");

/** 只執行標記 DEV_SERVER 的案例：替身與故障注入在正式建置一律停用，必須以 `next dev` 測試。 */
export default defineConfig({
  ...base,
  grepInvert: undefined,
  grep: new RegExp(DEV_SERVER),
  webServer: {
    ...server,
    command: `${PREPARE_DATABASE}pnpm run dev`,
    env: {
      ...server.env,
      // E2E 一律受控，不將測試申請送到外部寄信服務。
      NODE_OPTIONS: preload("newsletter-provider.cjs"),
      NEWSLETTER_E2E_CAPTURE_FILE: NEWSLETTER_CAPTURE_PATH,
      // 見 next.config.mjs：避免開發指示器進入截圖
      E2E_HIDE_DEV_INDICATOR: "1",
      // 見 src/proxy.ts：測試共用同一個 IP，不讓前面的測試用完後面的 API 額度
      E2E_DISABLE_API_RATE_LIMIT: "1",
      // 可控 CAPTCHA 替身：伺服器端見 src/lib/captcha/test-double.ts，客戶端見
      // src/components/captcha/use-recaptcha.ts，須與 site key `e2e-test` 同時出現。
      // 只能設定在這裡，絕不寫入 .env 檔案。
      NEWSLETTER_CAPTCHA_TEST_DOUBLE: "1",
      // 只啟用故障注入，仍須請求攜帶 e2e-discovery-fault=1 cookie 才觸發，
      // 見 src/lib/server/discovery-fault-injection.ts。
      DISCOVERY_FAULT_INJECTION: "1",
    },
  },
});
