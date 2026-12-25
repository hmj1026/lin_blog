import type { CaptchaFailureReason, CaptchaVerifier } from "@/lib/captcha/types";
import type { RateLimiter } from "@/lib/rate-limit/types";
import {
  CONTACT_CONSENT_VERSION,
  DEFAULT_SUCCESS_MESSAGE,
  inquiryExpiresAt,
  validateContactInput,
  type ContactFieldErrors,
  type ContactInput,
  type PublicInquiryType,
} from "../domain/inquiry";
import type { InquiryRepository, InquirySettingsRepository, InquiryTypeRepository } from "./ports";

export type FormUnavailableReason = "contact-page-off" | "form-off" | "no-enabled-type" | "captcha-not-configured";

export type SubmissionRequest = ContactInput & {
  submissionId: string;
  captchaToken: string;
  /** 只交給限流器，不得記錄或保存。 */
  sourceKey: string;
  hostname?: string;
};

export type SubmissionResult =
  | { status: "created"; id: string; message: string }
  | { status: "duplicate"; message: string }
  | { status: "unavailable" }
  | { status: "rate-limited"; retryAfterSeconds: number }
  | { status: "invalid"; errors: ContactFieldErrors }
  | { status: "type-unavailable" }
  | { status: "captcha-failed"; reason: CaptchaFailureReason };

/** 瀏覽器以 UUID 產生；只接受固定字元與長度。 */
const SUBMISSION_ID = /^[A-Za-z0-9-]{16,64}$/;

type Dependencies = {
  inquiries: InquiryRepository;
  types: InquiryTypeRepository;
  settings: InquirySettingsRepository;
  captcha: () => CaptchaVerifier;
  captchaConfigured: () => boolean;
  rateLimiter: () => RateLimiter;
  now: () => Date;
};

export function createInquirySubmission(deps: Dependencies) {
  /** 表單是否可用與原因；公開頁與送出共用同一個判斷。 */
  async function availability() {
    const [settings, allTypes] = await Promise.all([deps.settings.get(), deps.types.list()]);
    const types: PublicInquiryType[] = allTypes
      .filter((type) => type.enabled && !type.deletedAt)
      .map(({ id, slug, name, hint }) => ({ id, slug, name, hint }));
    const checks: Array<[boolean, FormUnavailableReason]> = [
      [!settings.showContact, "contact-page-off"],
      [!settings.showContactForm, "form-off"],
      [types.length === 0, "no-enabled-type"],
      [!deps.captchaConfigured(), "captcha-not-configured"],
    ];
    const reasons = checks.filter(([failed]) => failed).map(([, reason]) => reason);
    return { available: reasons.length === 0, reasons, types };
  }

  async function successMessage() {
    return (await deps.settings.get()).contactSuccessMessage || DEFAULT_SUCCESS_MESSAGE;
  }

  return {
    availability,

    /** 依序檢查頻率、重複、開放狀態、欄位、類型與人機驗證，通過後保存。 */
    async submit(request: SubmissionRequest): Promise<SubmissionResult> {
      const limit = await deps.rateLimiter().check(request.sourceKey);
      if (!limit.allowed) return { status: "rate-limited", retryAfterSeconds: limit.retryAfterSeconds };

      // 先查重複：已保存的重試即使表單剛關閉、或驗證 token 已使用過，仍回覆成功
      const duplicate = async (): Promise<SubmissionResult> => ({ status: "duplicate", message: await successMessage() });
      const validId = SUBMISSION_ID.test(request.submissionId);
      if (validId && await deps.inquiries.existsSubmission(request.submissionId)) return duplicate();

      const { available, types } = await availability();
      if (!available) return { status: "unavailable" };

      const { value, errors } = validateContactInput(request);
      if (!validId) errors.message ??= "表單已失效，請重新整理頁面後再送出";
      if (Object.keys(errors).length > 0) return { status: "invalid", errors };

      const findType = (candidates: PublicInquiryType[]) => candidates.find((candidate) => candidate.id === value.typeId);
      if (!findType(types)) return { status: "type-unavailable" };

      const verified = await deps.captcha().verify(request.captchaToken, { hostname: request.hostname });
      if (!verified.ok) {
        // 同一次填寫的並行請求可能已經存檔
        if (await deps.inquiries.existsSubmission(request.submissionId)) return duplicate();
        return { status: "captcha-failed", reason: verified.reason };
      }

      // 驗證需要對外呼叫，期間表單可能被關閉，類型可能被停用或改名
      const latest = await availability();
      if (!latest.available) return { status: "unavailable" };
      const type = findType(latest.types);
      if (!type) return { status: "type-unavailable" };

      const createdAt = deps.now();
      const created = await deps.inquiries.create({
        submissionId: request.submissionId,
        typeId: type.id,
        typeName: type.name,
        name: value.name,
        email: value.email,
        message: value.message,
        consentVersion: CONTACT_CONSENT_VERSION,
        createdAt,
        expiresAt: inquiryExpiresAt(createdAt),
      });
      if (created.status === "duplicate") return duplicate();
      return { status: "created", id: created.id, message: await successMessage() };
    },
  };
}
