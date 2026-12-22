import { BACKFILL_FILTERS, BACKFILL_PREVIEW_TTL_MS, BACKFILL_PREVIEW_VERSION, classifyBackfillCandidate } from "../domain/backfill-policy";
import type { BackfillCandidate, BackfillCategory, BackfillCounts } from "../domain/backfill-policy";
import type { createNewsletterAdministration } from "./administration";

/** 不含候選識別或收件人的可見快照。 */
export type BackfillPreviewSnapshot = { id: string; version: string; cutoff: Date; expiresAt: Date; counts: BackfillCounts; filters: typeof BACKFILL_FILTERS };

/** Repository 在一致 snapshot 內分類及保存候選輪次，UI 不可指定名單。 */
export interface NewsletterBackfillPreviewRepository {
  createPreview(input: { id: string; version: string; cutoff: Date; expiresAt: Date; classify: (candidate: BackfillCandidate) => BackfillCategory }): Promise<BackfillPreviewSnapshot>;
  getPreview(id: string): Promise<BackfillPreviewSnapshot | null>;
  purgePreviews(now: Date): Promise<number>;
}

/** 過期或不存在的預覽不能作為後續批次範圍。 */
export class NewsletterPreviewExpired extends Error {
  constructor() { super("Newsletter preview has expired or is unavailable"); }
}

/** 只讀資格與持久化預覽；此 application 沒有傳輸或簽發憑證依賴。 */
export function createNewsletterBackfillPreview(deps: {
  repo: NewsletterBackfillPreviewRepository; now: () => Date; createId: () => string;
  getReadiness: ReturnType<typeof createNewsletterAdministration>["getStatus"];
}) {
  /** 目前預算與準備狀態可變，快照候選範圍不隨重新讀取擴張。 */
  async function present(snapshot: BackfillPreviewSnapshot) {
    const readiness = await deps.getReadiness();
    const quota = readiness.quota;
    return { ...snapshot, readiness: { ready: readiness.ready, emailEnabled: readiness.emailEnabled, missingKeys: readiness.missingKeys, lastAcceptedAt: readiness.lastAcceptedAt },
      budget: { dailyRemaining: Math.max(0, quota.dailyLimit - quota.dailyUsed), monthlyRemaining: Math.max(0, quota.monthlyLimit - quota.monthlyUsed), backfillDailyLimit: quota.backfillDailyLimit, nextDay: quota.nextDay, nextMonth: quota.nextMonth },
      minimumQuotaDays: Math.ceil(snapshot.counts.ELIGIBLE / quota.backfillDailyLimit),
    };
  }
  return {
    /** 重複呼叫產生獨立預覽，不建立寄送工作或扣除名額。 */
    async create() {
      const now = deps.now();
      const snapshot = await deps.repo.createPreview({ id: deps.createId(), version: BACKFILL_PREVIEW_VERSION, cutoff: now,
        expiresAt: new Date(now.getTime() + BACKFILL_PREVIEW_TTL_MS), classify: (candidate) => classifyBackfillCandidate(candidate, { now }),
      });
      return present(snapshot);
    },
    /** 伺服器期限與版本檢查不能由 client 覆寫。 */
    async get(id: string) {
      const snapshot = await deps.repo.getPreview(id);
      if (!snapshot || snapshot.expiresAt <= deps.now() || snapshot.version !== BACKFILL_PREVIEW_VERSION) throw new NewsletterPreviewExpired();
      return present(snapshot);
    },
    /** 清除預覽同時移除候選引用，不保留額外個資副本。 */
    purgeExpired: () => deps.repo.purgePreviews(deps.now()),
  };
}
