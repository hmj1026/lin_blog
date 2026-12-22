import { error, integer } from "@/lib/validations/fields";
import { MIN_DEFERRED_RETENTION_DAYS, MAX_DEFERRED_RETENTION_DAYS } from "../domain/request-policy";

/** 不初始化 Newsletter runtime 的設定驗證介面，供其他模組使用。 */
export const deferredRetentionDaysSchema = integer.min(MIN_DEFERRED_RETENTION_DAYS, { error }).max(MAX_DEFERRED_RETENTION_DAYS, { error });
export { DEFAULT_DEFERRED_RETENTION_DAYS } from "../domain/request-policy";
