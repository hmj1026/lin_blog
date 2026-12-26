/** PostgreSQL adapter 回報唯一鍵衝突時的 `meta`。 */
export const uniqueConflict = (table: string, field: string) => ({
  modelName: table,
  driverAdapterError: { cause: { kind: "UniqueConstraintViolation", constraint: { index: `${table}_${field}_key` }, table } },
});
