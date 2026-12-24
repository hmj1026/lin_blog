"use client";

import { useState } from "react";

/**
 * 逐列編輯的清單用來判斷哪些列尚未儲存，並取回上次儲存的內容。
 * `fingerprint` 只取可編輯欄位，使用量或刪除狀態改變不算未儲存。
 */
export function useSavedRows<Row extends { id: string }>(initial: Row[], fingerprint: (row: Row) => string) {
  const [saved, setSaved] = useState(() => new Map(initial.map((row) => [row.id, row])));

  return {
    isChanged(row: Row) {
      const original = saved.get(row.id);
      return original !== undefined && fingerprint(original) !== fingerprint(row);
    },
    markSaved(row: Row) {
      setSaved((previous) => new Map(previous).set(row.id, row));
    },
    original(id: string) {
      return saved.get(id);
    },
  };
}
