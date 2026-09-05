/** 未確認 Newsletter 申請的保存期限（日）。 */
export const PENDING_SUBSCRIBER_RETENTION_DAYS = 30;

/** 單次 Cron 對每種 Newsletter retention 工作的最大處理筆數。 */
export const MAINTENANCE_BATCH_SIZE = 500;

/** 可在 aggregate 結果公開的固定工作代號。 */
export type MaintenanceJobName =
  | "scheduled-posts"
  | "audit-retention"
  | "newsletter-pending-retention"
  | "newsletter-credential-retention";

/** 單次維護的 aggregate-only 結果，不包含紀錄識別碼或錯誤內容。 */
export type MaintenanceResult = Readonly<{
  counts: Readonly<{
    published: number;
    auditPurged: number;
    pendingPurged: number;
    credentialsCleared: number;
  }>;
  failedJobs: readonly MaintenanceJobName[];
}>;

type MaintenanceDependencies = {
  publishScheduledPosts: (now: Date) => Promise<{ count: number }>;
  purgeExpiredAuditEvents: (now: Date) => Promise<number>;
  purgeExpiredPending: (params: { requestedBefore: Date; take: number }) => Promise<number>;
  clearExpiredCredentials: (params: { expiredBefore: Date; take: number }) => Promise<number>;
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
      const requestedBefore = new Date(current);
      requestedBefore.setUTCDate(
        requestedBefore.getUTCDate() - PENDING_SUBSCRIBER_RETENTION_DAYS
      );

      const [scheduledPosts, auditRetention, pendingRetention, credentialRetention] =
        await Promise.all([
          runJob("scheduled-posts", async () =>
            (await deps.publishScheduledPosts(current)).count
          ),
          runJob("audit-retention", () => deps.purgeExpiredAuditEvents(current)),
          runJob("newsletter-pending-retention", () =>
            deps.purgeExpiredPending({
              requestedBefore,
              take: MAINTENANCE_BATCH_SIZE,
            })
          ),
          runJob("newsletter-credential-retention", () =>
            deps.clearExpiredCredentials({
              expiredBefore: current,
              take: MAINTENANCE_BATCH_SIZE,
            })
          ),
        ]);

      const jobs = [scheduledPosts, auditRetention, pendingRetention, credentialRetention];
      return {
        counts: {
          published: scheduledPosts.count,
          auditPurged: auditRetention.count,
          pendingPurged: pendingRetention.count,
          credentialsCleared: credentialRetention.count,
        },
        failedJobs: jobs.filter((job) => job.failed).map((job) => job.job),
      };
    },
  };
}
