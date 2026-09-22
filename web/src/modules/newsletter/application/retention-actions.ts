import type { SubscriberRetentionRepository } from "./ports";

/** 保存期限維護所需的最小 application port。 */
type RetentionDependencies = { retentionRepo?: SubscriberRetentionRepository };

/** 建立 Newsletter 保存期限維護 actions。 */
export function createRetentionActions(deps: RetentionDependencies) {
  return {
    /** 透過 Newsletter application 邊界清除逾期申請，失敗由 maintenance 隔離。 */
    async purgeExpiredPending(params: { now: Date; take: number }): Promise<number> {
      if (!deps.retentionRepo) throw new Error("retentionRepo is not configured for this NewsletterUseCases instance");
      return deps.retentionRepo.purgeExpiredPending(params);
    },

    /** 清除已到期且冷卻結束的憑證，僅回傳清理筆數。 */
    async clearExpiredCredentials(params: { expiredBefore: Date; take: number }): Promise<number> {
      if (!deps.retentionRepo) throw new Error("retentionRepo is not configured for this NewsletterUseCases instance");
      return deps.retentionRepo.clearExpiredCredentials(params);
    },
  };
}
