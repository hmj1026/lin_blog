import type { NewsletterSubscriptionStatus } from "../domain";
import type { NewsletterSubscriptionListItem } from "./ports";

/** 與後台名單相同的篩選條件。 */
export type NewsletterSubscriptionFilter = Readonly<{ status: NewsletterSubscriptionStatus; search?: string }>;

export interface NewsletterSubscriptionExportRepository {
  count(filter: NewsletterSubscriptionFilter): Promise<number>;
  /** 依名單順序取下一批；`after` 是前一批最後一筆，該筆之後被刪除也不影響續讀。 */
  listBatch(
    filter: NewsletterSubscriptionFilter,
    after: NewsletterSubscriptionListItem | null,
    take: number
  ): Promise<readonly NewsletterSubscriptionListItem[]>;
}

const EXPORT_BATCH = 500;

/** 匯出只讀取名單的安全欄位，分批讀取避免一次載入全部。 */
export function createSubscriptionExport({ repo }: { repo: NewsletterSubscriptionExportRepository }) {
  return {
    count: (filter: NewsletterSubscriptionFilter) => repo.count(filter),
    async *rows(filter: NewsletterSubscriptionFilter): AsyncGenerator<NewsletterSubscriptionListItem> {
      let after: NewsletterSubscriptionListItem | null = null;
      for (;;) {
        const batch: readonly NewsletterSubscriptionListItem[] = await repo.listBatch(filter, after, EXPORT_BATCH);
        yield* batch;
        if (batch.length < EXPORT_BATCH) return;
        after = batch[batch.length - 1];
      }
    },
  };
}
