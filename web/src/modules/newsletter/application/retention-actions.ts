import type { NewsletterSubscriptionRetentionRepository } from "./ports";

/** 保存期限維護所需的最小 application port。 */
type RetentionDependencies = {
  retentionRepo?: NewsletterSubscriptionRetentionRepository;
  /** 寄信開關開啟且設定齊備；舊申請以此作為保存期起點。 */
  isDeliveryReady?: () => Promise<boolean>;
};

/** 建立 Newsletter 保存期限維護 actions。 */
export function createRetentionActions(deps: RetentionDependencies) {
  return {
    /** 透過 Newsletter application 邊界清除逾期申請，失敗由 maintenance 隔離。 */
    async purgeExpiredPending(params: { now: Date; take: number }): Promise<number> {
      if (!deps.retentionRepo) throw new Error("retentionRepo is not configured for this NewsletterUseCases instance");
      if (!deps.isDeliveryReady) throw new Error("isDeliveryReady is not configured for this NewsletterUseCases instance");
      if (await deps.isDeliveryReady()) await deps.retentionRepo.startHeldRetention(params.now);
      return deps.retentionRepo.purgeExpiredPending(params);
    },

    /** 清除已到期且冷卻結束的憑證，僅回傳清理筆數。 */
    async clearExpiredCredentials(params: { expiredBefore: Date; take: number }): Promise<number> {
      if (!deps.retentionRepo) throw new Error("retentionRepo is not configured for this NewsletterUseCases instance");
      return deps.retentionRepo.clearExpiredCredentials(params);
    },
  };
}
