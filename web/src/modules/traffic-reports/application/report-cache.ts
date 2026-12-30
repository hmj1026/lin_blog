const SUCCESS_TTL_MS = 60 * 60 * 1000;
/** 失敗只短暫保留，避免每次開頁都等待逾時，又能很快恢復。 */
const FAILURE_TTL_MS = 60 * 1000;

/** 存在程序記憶體的報表快取；同一鍵同時只會有一個讀取。 */
export function createReportCache(now: () => Date) {
  const entries = new Map<string, { value: Promise<unknown>; expiresAt: number }>();

  return function remember<T extends { status: "ok" | "failed" }>(key: string, load: () => Promise<T>): Promise<T> {
    const time = now().getTime();
    for (const [name, entry] of entries) if (entry.expiresAt <= time) entries.delete(name);

    const cached = entries.get(key);
    if (cached) return cached.value as Promise<T>;

    const entry = { value: load(), expiresAt: Infinity };
    entries.set(key, entry);
    void entry.value.then(({ status }) => {
      entry.expiresAt = now().getTime() + (status === "ok" ? SUCCESS_TTL_MS : FAILURE_TTL_MS);
    });
    return entry.value;
  };
}
