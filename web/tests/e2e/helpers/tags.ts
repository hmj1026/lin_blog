/**
 * 標記需要 CAPTCHA、寄信替身或故障注入的案例。這些替身在正式建置一律停用，
 * 因此由 playwright.dev.config.ts 以 `next dev` 執行，其餘案例測試正式建置。
 */
export const DEV_SERVER = "@dev-server";
