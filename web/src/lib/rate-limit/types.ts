/** 限流檢查結果。 */
export type RateLimitCheckResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** 限流 port；`sourceKey` 不得是可記錄的原始 IP。 */
export interface RateLimiter {
  check(sourceKey: string): Promise<RateLimitCheckResult>;
}
