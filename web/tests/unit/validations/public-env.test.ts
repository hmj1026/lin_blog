import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("公開環境保留網址原文、空白設定與各服務識別碼", async () => {
  vi.stubEnv("NODE_ENV", undefined);
  vi.stubEnv("NEXT_PUBLIC_APP_ENV", "staging");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", " https://example.org ");
  vi.stubEnv("NEXT_PUBLIC_UPLOAD_BASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_GA_ID", "ga");
  vi.stubEnv("NEXT_PUBLIC_GTM_ID", "gtm");
  vi.stubEnv("NEXT_PUBLIC_FB_PIXEL_ID", "");
  vi.stubEnv("NEXT_PUBLIC_RECAPTCHA_SITE_KEY", "captcha");
  expect((await import("@/env.public")).publicEnv).toStrictEqual({
    NODE_ENV: "development",
    NEXT_PUBLIC_APP_ENV: "staging",
    NEXT_PUBLIC_SITE_URL: " https://example.org ",
    NEXT_PUBLIC_UPLOAD_BASE_URL: undefined,
    NEXT_PUBLIC_GA_ID: "ga",
    NEXT_PUBLIC_GTM_ID: "gtm",
    NEXT_PUBLIC_FB_PIXEL_ID: "",
    NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "captcha",
  });
});

it("載入時依欄位順序回報所有無效公開設定", async () => {
  vi.stubEnv("NEXT_PUBLIC_APP_ENV", "");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "bad");
  vi.stubEnv("NEXT_PUBLIC_UPLOAD_BASE_URL", "/relative");
  await expect(import("@/env.public")).rejects.toMatchObject({
    issues: [
      { path: ["NEXT_PUBLIC_APP_ENV"], message: "Invalid enum value. Expected 'local' | 'staging' | 'production', received ''" },
      { path: ["NEXT_PUBLIC_SITE_URL"], message: "Invalid url" },
      { path: ["NEXT_PUBLIC_UPLOAD_BASE_URL"], message: "Invalid url" },
    ],
  });
});
