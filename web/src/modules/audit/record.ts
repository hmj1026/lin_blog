import "server-only";

/** 供其他模組在自己的交易中寫入稽核；寫入失敗時整個交易一併回滾。 */
export { recordAuditEventInTransaction } from "./infrastructure/prisma/record";
