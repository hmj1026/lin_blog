import { normalizeNewsletterSubscriptionEmail, type NewsletterSubscriptionStatus } from "../domain";

/** 依目前資料判斷不可刪除的原因。 */
export type ErasureRefusal = "email-mismatch" | "confirmation-required";
export type EraseSubscriptionResult = "erased" | "not-found" | "sending" | ErasureRefusal;

export interface NewsletterSubscriptionErasureRepository {
  /**
   * 在同一交易內鎖定訂閱關係、套用 `refuse`，通過後連同寄送工作與補寄名單永久刪除。
   * 信件寄送中回傳 `sending`，不刪除任何資料。
   */
  erase(params: {
    id: string;
    refuse: (current: { email: string; status: NewsletterSubscriptionStatus }) => ErasureRefusal | null;
  }): Promise<EraseSubscriptionResult>;
}

/** 當事人要求刪除個資：永久刪除，不留可還原的副本。 */
export function createSubscriptionErasure({ repo }: { repo: NewsletterSubscriptionErasureRepository }) {
  return {
    erase(input: { id: string; email: string; confirmedRequest: boolean }): Promise<EraseSubscriptionResult> {
      const typed = normalizeNewsletterSubscriptionEmail(input.email);
      return repo.erase({
        id: input.id,
        refuse(current) {
          if (typed !== normalizeNewsletterSubscriptionEmail(current.email)) return "email-mismatch";
          // 取消紀錄用來防止誤寄，不可當成無用資料清掉
          if (current.status === "UNSUBSCRIBED" && !input.confirmedRequest) return "confirmation-required";
          return null;
        },
      });
    },
  };
}
