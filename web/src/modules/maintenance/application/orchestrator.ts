/** 單次 Cron 對每種 Newsletter retention 工作的最大處理筆數。 */
export const MAINTENANCE_BATCH_SIZE = 500;

/** Cron 公開契約所需的已發布文章識別資料。 */
type PublishedScheduledPost = Readonly<{
  id: string;
  slug: string;
  publishedAt: Date | null;
}>;

/** 可在 aggregate 結果公開的固定工作代號。 */
export type MaintenanceJobName =
  | "scheduled-posts"
  | "audit-retention"
  | "newsletter-pending-retention"
  | "newsletter-delivery"
  | "newsletter-preview-retention"
  | "newsletter-delivery-retention"
  | "newsletter-credential-retention";

/** 單次維護結果；僅文章發布保留相容 DTO，其餘工作只公開 aggregate 與固定失敗代號。 */
export type MaintenanceResult = Readonly<{
  published: readonly PublishedScheduledPost[];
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
  publishScheduledPosts: (now: Date) => Promise<{ count: number; published: PublishedScheduledPost[] }>;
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

  /** 執行排程文章發布並保留既有 Cron API 所需的安全 DTO。 */
  async function publishScheduledPosts(now: Date): Promise<{
    job: "scheduled-posts";
    count: number;
    published: PublishedScheduledPost[];
    failed: boolean;
  }> {
    try {
      const result = await deps.publishScheduledPosts(now);
      return { job: "scheduled-posts", count: result.count, published: result.published, failed: false };
    } catch {
      deps.warn("maintenance.job_failure", { job: "scheduled-posts" });
      return { job: "scheduled-posts", count: 0, published: [], failed: true };
    }
  }

  return {
    /** 執行排程發佈與所有 retention 工作，並保留 Cron 相容回應所需的文章 DTO。 */
    async run(): Promise<MaintenanceResult> {
      const current = deps.now();

      const [scheduledPosts, auditRetention, pendingRetention, credentialRetention, delivery, previewRetention, deliveryRetention] =
        await Promise.all([
          publishScheduledPosts(current),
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
        published: scheduledPosts.published,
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
