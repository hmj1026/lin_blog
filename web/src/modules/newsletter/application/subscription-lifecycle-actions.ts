import { NEWSLETTER_CONSENT_NOTICE_VERSION, validateOptionalNewsletterSubscriptionName } from "../domain";
import { getPendingRequestDeadline } from "../domain/request-policy";
import type { NewsletterCredentialService, NewsletterSubscriptionWriteRepository } from "./ports";

/** 確認訂閱 action 的泛化結果。 */
export type ConfirmSubscriptionResult =
  | { status: "confirmed" }
  | { status: "invalid-input" }
  | { status: "invalid-or-expired" };
/** 取消訂閱 action 的泛化結果。 */
export type UnsubscribeResult = { status: "unsubscribed" } | { status: "invalid-or-expired" };

/** 確認與取消訂閱所需的最小 application ports。 */
type NewsletterLifecycleDependencies = {
  writeRepo: NewsletterSubscriptionWriteRepository;
  credentialService: NewsletterCredentialService;
  now: () => Date;
};

/** 建立確認與取消訂閱 actions。 */
export function createSubscriptionLifecycleActions(deps: NewsletterLifecycleDependencies) {
  return {
    /** 以 confirmation token 明確確認訂閱；合法重播維持冪等成功。 */
    async confirm(input: { token: string; name?: unknown }): Promise<ConfirmSubscriptionResult> {
      const name = validateOptionalNewsletterSubscriptionName(input.name);
      if (!name.ok) return { status: "invalid-input" };
      if (typeof input.token !== "string" || !input.token.trim()) return { status: "invalid-or-expired" };
      const now = deps.now();
      const result = await deps.writeRepo.transactByCredential({
        purpose: "confirmation",
        tokenHash: deps.credentialService.hashToken(input.token),
        mutate(existing) {
          const credential = existing.confirmationCredential;
          if (!credential || credential.expiresAt.getTime() <= now.getTime()) return { record: existing, result: "invalid" as const };
          if (existing.status === "CONFIRMED") return { record: existing, result: "confirmed" as const };
          if (existing.status !== "PENDING" || getPendingRequestDeadline(existing).getTime() <= now.getTime()) {
            return { record: existing, result: "invalid" as const };
          }
          return {
            record: { ...existing, name: name.value, status: "CONFIRMED" as const, confirmedAt: now, consentNoticeVersion: NEWSLETTER_CONSENT_NOTICE_VERSION },
            result: "confirmed" as const,
          };
        },
      });
      return result === "confirmed" ? { status: "confirmed" } : { status: "invalid-or-expired" };
    },

    /** 以 management token 明確取消；合法重播維持冪等成功。 */
    async unsubscribe(input: { token: string }): Promise<UnsubscribeResult> {
      if (typeof input.token !== "string" || !input.token.trim()) return { status: "invalid-or-expired" };
      const now = deps.now();
      const result = await deps.writeRepo.transactByCredential({
        purpose: "management",
        tokenHash: deps.credentialService.hashToken(input.token),
        mutate(existing) {
          const credential = existing.managementCredential;
          if (!credential || credential.expiresAt.getTime() <= now.getTime()) return { record: existing, result: "invalid" as const };
          if (existing.status === "UNSUBSCRIBED") return { record: existing, result: "unsubscribed" as const };
          if (existing.status !== "CONFIRMED") return { record: existing, result: "invalid" as const };
          return {
            record: { ...existing, name: null, status: "UNSUBSCRIBED" as const, lastUnsubscribedAt: now, confirmationCredential: null },
            result: "unsubscribed" as const,
          };
        },
      });
      return result === "unsubscribed" ? { status: "unsubscribed" } : { status: "invalid-or-expired" };
    },
  };
}
