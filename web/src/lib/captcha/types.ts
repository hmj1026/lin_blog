/** CAPTCHA 驗證失敗原因；只供內部判斷，不得原樣回傳。 */
export type CaptchaFailureReason =
  | "missing-token"
  | "invalid-token"
  | "hostname-mismatch"
  | "provider-error"
  | "not-configured";

/** CAPTCHA 驗證結果。 */
export type CaptchaVerifyResult = { ok: true } | { ok: false; reason: CaptchaFailureReason };

/** CAPTCHA 驗證 port。 */
export interface CaptchaVerifier {
  verify(token: string | null | undefined, context?: { hostname?: string }): Promise<CaptchaVerifyResult>;
}
