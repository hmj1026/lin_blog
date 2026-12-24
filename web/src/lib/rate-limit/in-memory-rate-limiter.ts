/**
 * 公開表單端點用的 process-local 限流器。
 *
 * 限制（single instance only）：計數存放於本 process 記憶體內的 `Map`。若部署改為
 * 多個 replica，各實例會各自計數，限流形同虛設；水平擴展前 SHALL 先換成共享
 * store。建構子依 `replicaCount` 做部署守門：大於 1 時直接拋出例外。
 */
import crypto from "crypto";
import { normalizeRoutePattern } from "@/lib/rate-limit-key";

/** 限流檢查結果。 */
export type RateLimitCheckResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** 限流 port；`sourceKey` 不得是可記錄的原始 IP。 */
export interface RateLimiter {
  check(sourceKey: string): Promise<RateLimitCheckResult>;
}

/** `windowSeconds` 上限（24 小時），避免設定錯誤造成永久累積或記憶體異常增長 */
export const MAX_WINDOW_SECONDS = 24 * 60 * 60;
/** `maxRequests` 上限，避免設定錯誤造成限流形同虛設 */
export const MAX_REQUESTS_CAP = 1000;
/**
 * 機會性掃描間隔（呼叫次數）。每滿此次數的 `check()` 呼叫即執行一次全表
 * 掃描，移除已完全過期的來源，防止來源輪換（例如變動 IP）造成 Map 無界成長。
 */
export const SWEEP_INTERVAL_CALLS = 100;
/**
 * 追蹤來源數的硬上限，作為掃描機制之外的縱深防禦：即使掃描尚未觸發，
 * Map 大小也不會超過此值，超過時以 FIFO 淘汰最早插入的來源。
 */
export const MAX_TRACKED_SOURCES = 10_000;

export type RateLimiterSettings = Readonly<{
  windowSeconds: number;
  maxRequests: number;
  /** 目前部署的 process/replica 數量（預設 1）。 */
  replicaCount?: number;
  /** 來源雜湊用的 HMAC 密鑰；未設定時每個 process 隨機產生。 */
  sourceHashSecret?: string;
}>;

export type RateLimiterConfig = RateLimiterSettings & Readonly<{
  /** 儲存鍵的路由部分。 */
  routeKey: string;
  /** 錯誤訊息中的環境變數前綴，例如 `CONTACT`。 */
  envPrefix: string;
  /** 錯誤訊息中的限流器名稱。 */
  name: string;
}>;

export type RateLimiterDeps = Readonly<{
  /** 可注入的時間來源（測試用），預設 `Date.now` */
  now?: () => number;
  /** 可注入的儲存 Map（測試用），預設建立新的 Map */
  store?: Map<string, number[]>;
}>;

function assertPositiveIntegerWithinCap(value: number, name: string, cap: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid ${name}: must be a positive integer, received ${String(value)}`);
  }
  if (value > cap) {
    throw new Error(`Invalid ${name}: ${value} exceeds the maximum allowed value of ${cap}`);
  }
}

/**
 * 以 HMAC-SHA256 把來源識別轉為不可逆摘要。IPv4 這類低熵輸入若只用未加鹽雜湊，
 * 可預先計算全部位址反查，因此一律以密鑰計算。
 */
export function hashSourceKey(rawSource: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(rawSource).digest("hex");
}

/**
 * 建立 process-local 限流器。
 *
 * @throws {Error} `windowSeconds`/`maxRequests` 非正整數或超過上限時 fail fast
 * @throws {Error} `replicaCount` 有提供但非正整數時 fail fast（守門不可被非法設定繞過）
 * @throws {Error} `replicaCount > 1` 時 fail fast，要求先切換至共享 store
 */
export function createInMemoryRateLimiter(config: RateLimiterConfig, deps: RateLimiterDeps = {}): RateLimiter {
  assertPositiveIntegerWithinCap(config.windowSeconds, `${config.envPrefix}_RATE_LIMIT_WINDOW_SECONDS`, MAX_WINDOW_SECONDS);
  assertPositiveIntegerWithinCap(config.maxRequests, `${config.envPrefix}_RATE_LIMIT_MAX`, MAX_REQUESTS_CAP);

  const replicaCount = config.replicaCount ?? 1;
  if (!Number.isInteger(replicaCount) || replicaCount <= 0) {
    throw new Error(
      `Invalid APP_REPLICA_COUNT: must be a positive integer, received ${String(replicaCount)}`
    );
  }
  if (replicaCount > 1) {
    throw new Error(
      `${config.name} is process-local and cannot enforce limits correctly when ` +
        "APP_REPLICA_COUNT > 1; switch this port to a shared store (e.g. Redis) before " +
        "running more than one replica."
    );
  }

  const now = deps.now ?? Date.now;
  const store = deps.store ?? new Map<string, number[]>();
  const windowMs = config.windowSeconds * 1000;
  const routeKey = normalizeRoutePattern(config.routeKey);
  const sourceHashSecret = config.sourceHashSecret || crypto.randomBytes(32).toString("hex");

  let callsSinceLastSweep = 0;

  /** 每 `SWEEP_INTERVAL_CALLS` 次呼叫移除全部時間戳皆已過期的 entry。 */
  function sweepExpiredEntries(currentTime: number): void {
    callsSinceLastSweep += 1;
    if (callsSinceLastSweep < SWEEP_INTERVAL_CALLS) return;
    callsSinceLastSweep = 0;

    const windowStart = currentTime - windowMs;
    for (const [key, timestamps] of store.entries()) {
      const valid = timestamps.filter((timestamp) => timestamp > windowStart);
      if (valid.length === 0) {
        store.delete(key);
      } else {
        store.set(key, valid);
      }
    }
  }

  /** 新增鍵之前若已達硬上限，淘汰最早插入的一筆。 */
  function evictOldestIfAtCapacity(key: string): void {
    if (store.has(key) || store.size < MAX_TRACKED_SOURCES) return;
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) {
      store.delete(oldestKey);
    }
  }

  return {
    async check(sourceKey: string): Promise<RateLimitCheckResult> {
      const key = `${routeKey}:${hashSourceKey(sourceKey, sourceHashSecret)}`;
      const currentTime = now();

      sweepExpiredEntries(currentTime);

      const windowStart = currentTime - windowMs;
      const timestamps = (store.get(key) ?? []).filter((timestamp) => timestamp > windowStart);

      if (timestamps.length >= config.maxRequests) {
        const retryAfterMs = timestamps[0] + windowMs - currentTime;
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
      }

      evictOldestIfAtCapacity(key);
      timestamps.push(currentTime);
      store.set(key, timestamps);
      return { allowed: true };
    },
  };
}
