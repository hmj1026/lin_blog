import { logger } from "@/lib/logger";

/** 對照表最長沿用時間。 */
const MAX_AGE_MS = 60_000;
/** 讀取逾時即沿用上一份，避免資料庫無回應時擋住公開頁。 */
const LOAD_TIMEOUT_MS = 2_000;
const STALE_QUERY_MS = 30_000;

type CacheState<T> = {
  version: number;
  value?: T;
  loadedVersion?: number;
  loadedAt: number;
  inflight?: { version: number; startedAt: number; done: Promise<void> };
  /** 最後一個發出的查詢序號。 */
  sequence: number;
};

// proxy 與 route handler 分屬不同的打包結果，放在 globalThis 才能讓異動後立即失效。
// 僅限單一行程；多個實例時其他實例最多延遲 MAX_AGE_MS。
const globalWithState = globalThis as { __slugRedirectState?: CacheState<unknown> };
const state: CacheState<unknown> = (globalWithState.__slugRedirectState ??= { version: 0, loadedAt: 0, sequence: 0 });

/** 代稱或公開狀態異動後呼叫，下一次查詢會重新讀取。 */
export function invalidateSlugRedirects(): void {
  state.version += 1;
}

async function withTimeout<T>(task: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), LOAD_TIMEOUT_MS);
  });
  try {
    return await Promise.race([task, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function createCache(cache: CacheState<unknown>) {
  const isFresh = (version: number) => cache.loadedVersion === version && Date.now() - cache.loadedAt < MAX_AGE_MS;

  /** 失敗與逾時也記錄時間，資料庫中斷時不會每個請求都重試或等待。 */
  function markLoaded(version: number) {
    cache.loadedVersion = version;
    cache.loadedAt = Date.now();
  }

  const errorCode = (error: unknown) => (error instanceof Error ? error.name : "UNKNOWN");

  /** 仍在等待的查詢；超過 STALE_QUERY_MS 視為失效，避免永不結束的查詢讓對照表停在舊版。 */
  function runningQuery() {
    const query = cache.inflight;
    return query && Date.now() - query.startedAt < STALE_QUERY_MS ? query : undefined;
  }

  async function run<T>(load: () => Promise<T>, version: number, sequence: number): Promise<void> {
    try {
      const value = await load();
      // 已被較新的查詢取代時丟棄
      if (sequence === cache.sequence) cache.value = value;
    } catch (error) {
      logger.error("slug_redirect.load_failed", { code: errorCode(error) });
    }
    if (sequence !== cache.sequence) return;
    markLoaded(version);
    cache.inflight = undefined;
  }

  function startQuery<T>(load: () => Promise<T>, version: number) {
    cache.sequence += 1;
    cache.inflight = { version, startedAt: Date.now(), done: run(load, version, cache.sequence) };
    return cache.inflight;
  }

  /** 同一時間只有一個查詢，資料庫緩慢時不堆積；查詢途中代稱異動，等它結束再讀一次。 */
  async function refresh<T>(load: () => Promise<T>, version: number): Promise<void> {
    let query = runningQuery();
    while (query && query.version < version) {
      await query.done;
      query = runningQuery();
    }
    // 一律讀目前版本：已放行的舊請求接手發查詢時，不必再為舊版本多讀一次
    if (isFresh(state.version)) return;
    await (query ?? startQuery(load, state.version)).done;
  }

  /** 取得快取的對照表；尚未成功讀取過時回傳 undefined。 */
  async function read<T>(load: () => Promise<T>): Promise<T | undefined> {
    const { version } = state;
    if (!isFresh(version)) {
      try {
        // 逾時只放行這次請求，查詢仍繼續，完成後更新對照表
        await withTimeout(refresh(load, version));
      } catch (error) {
        logger.error("slug_redirect.load_failed", { code: errorCode(error) });
        markLoaded(version);
      }
    }
    return cache.value as T | undefined;
  }

  return read;
}

const globalTools = globalThis as { __toolSlugRedirectState?: CacheState<unknown> };
const toolState = (globalTools.__toolSlugRedirectState ??= { version: 0, loadedAt: 0, sequence: 0 });
export const readCachedRedirects = createCache(state);
export const readCachedToolRedirects = createCache(toolState);
