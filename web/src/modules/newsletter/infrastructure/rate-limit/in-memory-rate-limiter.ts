/**
 * Newsletter 訂閱端點專用的限流器：共用的 process-local 實作加上本模組的路由鍵
 * 與環境變數名稱（見 design.md D4）。
 */
import { createInMemoryRateLimiter, type RateLimiterDeps, type RateLimiterSettings } from "@/lib/rate-limit/in-memory-rate-limiter";
import type { NewsletterRateLimiter } from "../../application/ports";

export {
  hashSourceKey,
  MAX_REQUESTS_CAP,
  MAX_TRACKED_SOURCES,
  MAX_WINDOW_SECONDS,
  SWEEP_INTERVAL_CALLS,
} from "@/lib/rate-limit/in-memory-rate-limiter";

export type NewsletterRateLimiterConfig = RateLimiterSettings;
export type NewsletterRateLimiterDeps = RateLimiterDeps;

/** 建立 newsletter 專用的限流器；設定錯誤時 fail fast。 */
export function createInMemoryNewsletterRateLimiter(
  config: NewsletterRateLimiterConfig,
  deps: NewsletterRateLimiterDeps = {}
): NewsletterRateLimiter {
  return createInMemoryRateLimiter(
    { ...config, routeKey: "/api/newsletter/subscribe", envPrefix: "NEWSLETTER", name: "NewsletterRateLimiter" },
    deps
  );
}
