import { NEWSLETTER_COPY_LIMITS } from "../domain/section-copy";

/** 供其他模組使用的入口；模組之間不直接匯入彼此的 domain。 */
export { NEWSLETTER_COPY_LIMITS };

/** 訂閱區塊的開關與文案：在一般設定入口或還原中變更時，須另有訂閱設定權限。 */
export const NEWSLETTER_SECTION_FIELDS: readonly string[] = ["showNewsletter", ...Object.keys(NEWSLETTER_COPY_LIMITS)];
