/**
 * 唯一鍵衝突（P2002）涉及的欄位；無法判斷時回傳空陣列。
 *
 * PostgreSQL adapter 只提供索引名稱，例如 `Role_key_key`；依 Prisma 的命名規則
 * `<資料表>_<欄位…>_key` 取出欄位。
 */
export function uniqueConflictFields(meta: unknown): string[] {
  const cause = (meta as { driverAdapterError?: { cause?: { constraint?: { index?: string; fields?: string[] }; table?: string } } } | undefined)
    ?.driverAdapterError?.cause;
  if (cause?.constraint?.fields) return cause.constraint.fields;
  const index = cause?.constraint?.index;
  const prefix = `${cause?.table}_`;
  return index?.startsWith(prefix) && index.endsWith("_key") ? index.slice(prefix.length, -"_key".length).split("_") : [];
}
