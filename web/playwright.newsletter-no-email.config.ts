import { defineConfig } from "@playwright/test";
import base from "./playwright.dev.config";

const server = Array.isArray(base.webServer) ? base.webServer[0] : base.webServer;
if (!server) throw new Error("無寄信 E2E 需要開發模式 Playwright webServer 設定");

/** 無寄信驗收沿用既有 Playwright runner，僅清空選用 transport 設定。 */
export default defineConfig({
  ...base,
  grep: undefined,
  testMatch: "newsletter-no-email.spec.ts",
  projects: [{ name: "chromium-anon", use: base.projects?.[1]?.use }],
  webServer: {
    ...server,
    reuseExistingServer: false,
    env: {
      ...server?.env,
      RESEND_API_KEY: "", NEWSLETTER_FROM_EMAIL: "", NEWSLETTER_REPLY_TO_EMAIL: "",
      NEWSLETTER_PRIVACY_EMAIL: "", NEWSLETTER_TOKEN_SECRET: "",
    },
  },
});
