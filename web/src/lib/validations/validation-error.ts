/** 對外訊息沿用既有型別名稱，避免將輸入值寫入錯誤。 */
export function received(value: unknown) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isNaN(value)) return "nan";
  if (value instanceof Date) return "date";
  return typeof value;
}

/** 伺服器與公開環境共用相同的列舉錯誤文字。 */
export function invalidEnumMessage(values: readonly unknown[], input: unknown) {
  const options = values.map(value => `'${String(value)}'`).join(" | ");
  if (typeof input !== "string" && typeof input !== "number") {
    return `Expected ${options}, received ${received(input)}`;
  }
  return `Invalid enum value. Expected ${options}, received '${input}'`;
}
