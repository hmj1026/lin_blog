import type { z } from "zod";

export type StoredItemProblem = { key?: string; reason: "unknown" | "duplicate" | "invalid" };

const keyOf = (item: unknown) => {
  const key = item && typeof item === "object" ? (item as { key?: unknown }).key : undefined;
  return typeof key === "string" ? key : undefined;
};

/**
 * 逐項讀取已儲存的清單，讓項目增減或單項損壞時保留其他內容與順序。
 *
 * 不認得的項目略過；重複或內容無效的項目使用預設，位置不變；缺少的項目補在預設順序的前一項之後。
 */
export function readStoredItems<T extends { key: string }>(
  stored: unknown, schema: z.ZodType<T>, defaults: readonly T[], report: (problem: StoredItemProblem) => void,
): T[] {
  if (stored == null) return [...defaults];
  if (!Array.isArray(stored)) {
    report({ reason: "invalid" });
    return [...defaults];
  }

  const items = new Map<string, T>();
  for (const raw of stored) {
    const key = keyOf(raw);
    const fallback = defaults.find((item) => item.key === key);
    if (!key || !fallback) {
      report({ key, reason: "unknown" });
      continue;
    }
    const parsed = schema.safeParse(raw);
    const duplicate = items.has(key);
    if (duplicate || !parsed.success) report({ key, reason: duplicate ? "duplicate" : "invalid" });
    items.set(key, duplicate || !parsed.success ? fallback : parsed.data);
  }

  return insertMissing([...items.values()], defaults);
}

/** 缺少的項目補在預設順序的前一項之後，既有項目的順序與內容不變。 */
export function insertMissing<T extends { key: string }>(items: readonly T[], defaults: readonly T[]): T[] {
  return defaults.reduce<T[]>((result, item, index) => {
    if (result.some(({ key }) => key === item.key)) return result;
    const previous = defaults[index - 1]?.key;
    return result.toSpliced(result.findIndex(({ key }) => key === previous) + 1, 0, item);
  }, [...items]);
}
