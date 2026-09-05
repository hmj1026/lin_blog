/** 單次 Cron 對每種 Newsletter retention 工作的最大處理筆數。 */
export const MAINTENANCE_BATCH_SIZE = 500;

/** 可在 aggregate 結果公開的固定工作代號。 */
export type MaintenanceJobName =
  | "scheduled-posts"
  | "audit-retention"
  | "newsletter-pending-retention"
  | "newsletter-delivery"
  | "newsletter-preview-retention"
  | "newsletter-delivery-retention"
  | "newsletter-credential-retention";

/** 單次維護的 aggregate-only 結果，不包含紀錄識別碼或錯誤內容。 */
export type MaintenanceResult = Readonly<{
  counts: Readonly<{
    published: number;
    auditPurged: number;
    pendingPurged: number;
    credentialsCleared: number;
    deliveryAccepted: number;
    deliveryPurged: number;
    previewsPurged: number;
  }>;
  failedJobs: readonly MaintenanceJobName[];
}>;

type MaintenanceDependencies = {
  publishScheduledPosts: (now: Date) => Promise<{ count: number }>;
  purgeExpiredAuditEvents: (now: Date) => Promise<number>;
  purgeExpiredPending: (params: { now: Date; take: number }) => Promise<number>;
  clearExpiredCredentials: (params: { expiredBefore: Date; take: number }) => Promise<number>;
  purgeNewsletterDeliveryMetadata?: (take: number) => Promise<number>;
  purgeNewsletterPreviews?: () => Promise<number>;
  dispatchNewsletter?: () => Promise<{ accepted: number }>;
  now: () => Date;
  warn: (event: string, context: { job: MaintenanceJobName }) => void;
};

/**
 * 建立單一維護 orchestrator。所有工作共享同一 injected clock，個別失敗只記錄
 * 固定工作代號並回傳零，不會阻擋其他工作或暴露例外內容。
 */
export function createMaintenanceOrchestrator(deps: MaintenanceDependencies) {
  /** 執行一個有錯誤隔離的 aggregate 計數工作。 */
  async function runJob(
    job: MaintenanceJobName,
    task: () => Promise<number>
  ): Promise<{ job: MaintenanceJobName; count: number; failed: boolean }> {
    try {
      return { job, count: await task(), failed: false };
    } catch {
      deps.warn("maintenance.job_failure", { job });
      return { job, count: 0, failed: true };
    }
  }

  return {
    /** 執行排程發佈與所有 retention 工作，僅回傳 aggregate counts。 */
    async run(): Promise<MaintenanceResult> {
      const current = deps.now();

      const [scheduledPosts, auditRetention, pendingRetention, credentialRetention, delivery, previewRetention, deliveryRetention] =
        await Promise.all([
          runJob("scheduled-posts", async () =>
            (await deps.publishScheduledPosts(current)).count
          ),
          runJob("audit-retention", () => deps.purgeExpiredAuditEvents(current)),
          runJob("newsletter-pending-retention", () =>
            deps.purgeExpiredPending({
              now: current,
              take: MAINTENANCE_BATCH_SIZE,
            })
          ),
          runJob("newsletter-credential-retention", () =>
            deps.clearExpiredCredentials({
              expiredBefore: current,
              take: MAINTENANCE_BATCH_SIZE,
            })
          ),
          runJob("newsletter-delivery", async () => deps.dispatchNewsletter ? (await deps.dispatchNewsletter()).accepted : 0),
          runJob("newsletter-preview-retention", async () => deps.purgeNewsletterPreviews ? deps.purgeNewsletterPreviews() : 0),
          runJob("newsletter-delivery-retention", async () => deps.purgeNewsletterDeliveryMetadata ? deps.purgeNewsletterDeliveryMetadata(MAINTENANCE_BATCH_SIZE) : 0),
        ]);

      const jobs = [scheduledPosts, auditRetention, pendingRetention, credentialRetention, delivery, previewRetention, deliveryRetention];
      return {
        counts: {
          published: scheduledPosts.count,
          auditPurged: auditRetention.count,
          pendingPurged: pendingRetention.count,
          credentialsCleared: credentialRetention.count,
          deliveryAccepted: delivery.count,
          deliveryPurged: deliveryRetention.count,
          previewsPurged: previewRetention.count,
        },
        failedJobs: jobs.filter((job) => job.failed).map((job) => job.job),
      };
    },
  };
}
