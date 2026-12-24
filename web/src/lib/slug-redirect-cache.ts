import { logger } from "@/lib/logger";

/** 對照表最長沿用時間。 */
const MAX_AGE_MS = 60_000;
/** 讀取逾時即沿用上一份，避免資料庫無回應時擋住公開頁。 */
const LOAD_TIMEOUT_MS = 2_000;

type CacheState<T> = {
  version: number;
  value?: T;
  loadedVersion?: number;
  loadedAt: number;
  inflight?: { version: number; done: Promise<void> };
};

// proxy 與 route handler 分屬不同的打包結果，放在 globalThis 才能讓異動後立即失效。
// 僅限單一行程；多個實例時其他實例最多延遲 MAX_AGE_MS。
const globalWithState = globalThis as { __slugRedirectState?: CacheState<unknown> };
const state: CacheState<unknown> = (globalWithState.__slugRedirectState ??= { version: 0, loadedAt: 0 });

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

const isFresh = (version: number) => state.loadedVersion === version && Date.now() - state.loadedAt < MAX_AGE_MS;

/** 失敗與逾時也記錄時間，資料庫中斷時不會每個請求都重試或等待。 */
function markLoaded(version: number) {
  state.loadedVersion = version;
  state.loadedAt = Date.now();
}

const errorCode = (error: unknown) => (error instanceof Error ? error.name : "UNKNOWN");

async function run<T>(load: () => Promise<T>, version: number): Promise<void> {
  try {
    state.value = await load();
  } catch (error) {
    logger.error("slug_redirect.load_failed", { code: errorCode(error) });
  }
  markLoaded(version);
  state.inflight = undefined;
}

/** 同一時間只有一個查詢，資料庫緩慢時不堆積；查詢途中代稱異動，等它結束再讀一次。 */
async function refresh<T>(load: () => Promise<T>, version: number): Promise<void> {
  while (state.inflight && state.inflight.version < version) await state.inflight.done;
  if (isFresh(version)) return;
  state.inflight ??= { version, done: run(load, version) };
  await state.inflight.done;
}

/** 取得快取的對照表；尚未成功讀取過時回傳 undefined。 */
export async function readCachedRedirects<T>(load: () => Promise<T>): Promise<T | undefined> {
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
  return state.value as T | undefined;
}
