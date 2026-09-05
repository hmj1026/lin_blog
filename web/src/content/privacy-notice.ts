import { NEWSLETTER_CONSENT_NOTICE_VERSION } from "@/modules/newsletter/client";

/**
 * 公開隱私說明的 source-controlled metadata。
 * 純編輯修正只更新隱私版本／生效日；Newsletter 用途、範圍、接收者或保存政策
 * 有實質擴張時，必須另行更新 domain consent version 並要求重新確認。
 */
export const PRIVACY_NOTICE = Object.freeze({
  version: "2026-09-05-v1",
  effectiveDate: "2026-09-05",
  newsletterConsentVersion: NEWSLETTER_CONSENT_NOTICE_VERSION,
});
