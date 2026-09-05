import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

const server = Array.isArray(base.webServer) ? base.webServer[0] : base.webServer;

/** 無寄信驗收沿用既有 Playwright runner，僅清空選用 transport 設定。 */
export default defineConfig({
  ...base,
  testMatch: "newsletter-no-email.spec.ts",
  projects: [{ name: "chromium-anon", use: base.projects?.[1]?.use }],
  webServer: {
    ...server,
    command: "npm run dev",
    reuseExistingServer: false,
    env: {
      ...server?.env,
      RESEND_API_KEY: "", NEWSLETTER_FROM_EMAIL: "", NEWSLETTER_REPLY_TO_EMAIL: "",
      NEWSLETTER_PRIVACY_EMAIL: "", NEWSLETTER_TOKEN_SECRET: "",
    },
  },
});
