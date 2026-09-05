import { REQUEST_DAY_MS } from "../domain/request-policy";

/** 僅供 server 內部綁定測試證據；公開 DTO 不包含 fingerprint。 */
export type NewsletterConfigurationStatus = { emailEnabled: boolean; missingKeys: string[]; fingerprint: string | null };

/** 後台測試工作的安全結果，不保存收件信箱或信件內容。 */
export type NewsletterTestResult = { id: string; status: string; requestedAt: Date; acceptedAt: Date | null; errorCode: string | null };

/** 測試沿用持久化工作，由原子去重與 worker 配額管理。 */
export interface NewsletterAdministrationRepository {
  getBudgetUsage(now: Date): Promise<{ dailyUsed: number; monthlyUsed: number; dailyLimit: number; monthlyLimit: number; backfillDailyLimit: number; nextDay: Date; nextMonth: Date }>;
  enqueueTest(input: { id: string; now: Date; fingerprint: string }): Promise<NewsletterTestResult>;
  getTestEvidence(fingerprint: string | null): Promise<{ latest: NewsletterTestResult | null; acceptedAt: Date | null }>;
}

/** 尚未就緒是可回覆的操作結果，不暴露設定值。 */
export class NewsletterConfigurationUnavailable extends Error {
  constructor() { super("Newsletter test configuration is unavailable"); }
}

/** 管理者操作只建立工作；成功證據只用來核准批次開始／恢復。 */
export function createNewsletterAdministration(deps: {
  repo: NewsletterAdministrationRepository; now: () => Date; createId: () => string;
  getConfiguration: () => Promise<NewsletterConfigurationStatus>;
}) {
  return {
    /** 收件人只由 server runtime 決定；此介面不接受 request payload。 */
    async requestTest() {
      const config = await deps.getConfiguration();
      if (!config.emailEnabled || config.missingKeys.length || !config.fingerprint) throw new NewsletterConfigurationUnavailable();
      return deps.repo.enqueueTest({ id: deps.createId(), now: deps.now(), fingerprint: config.fingerprint });
    },
    /** 相同配置、未來時間排除，且成功證據嚴格小於 24 小時。 */
    async getStatus() {
      const config = await deps.getConfiguration();
      const [evidence, quota] = await Promise.all([deps.repo.getTestEvidence(config.fingerprint), deps.repo.getBudgetUsage(deps.now())]);
      const age = evidence.acceptedAt ? deps.now().getTime() - evidence.acceptedAt.getTime() : Infinity;
      return { emailEnabled: config.emailEnabled, missingKeys: config.missingKeys, quota,
        ready: config.emailEnabled && config.missingKeys.length === 0 && config.fingerprint !== null && age >= 0 && age < REQUEST_DAY_MS,
        latestTest: evidence.latest, lastAcceptedAt: evidence.acceptedAt,
      };
    },
  };
}
