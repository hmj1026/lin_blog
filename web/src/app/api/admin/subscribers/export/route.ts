import { jsonError } from "@/lib/api-utils";
import type { CsvValue } from "@/lib/csv";
import { formatTaipeiDateTime } from "@/lib/format";
import { auditedCsvExport, rejectCrossSiteExport } from "@/lib/server/admin-export";
import { EXPORT_PERMISSION, guardedRoute } from "@/lib/server/guarded-route";
import { newsletterExport, type NewsletterSubscriptionListItem } from "@/modules/newsletter";
import {
  MAX_NEWSLETTER_SEARCH_LENGTH,
  NEWSLETTER_STATUS_LABELS,
  isNewsletterSubscriptionStatus,
  newsletterPlacementLabel,
} from "@/modules/newsletter/client";

export const dynamic = "force-dynamic";

const HEADER = ["Email", "姓名", "狀態", "同意版本", "訂閱位置", "申請時間", "確認時間", "取消時間"];

const time = (value: Date | null) => (value ? formatTaipeiDateTime(value) : "");

async function* toCsvRows(items: AsyncIterable<NewsletterSubscriptionListItem>): AsyncGenerator<CsvValue[]> {
  for await (const item of items) {
    yield [
      item.email, item.name, NEWSLETTER_STATUS_LABELS[item.status], item.consentNoticeVersion,
      newsletterPlacementLabel(item.placement), time(item.requestedAt), time(item.confirmedAt), time(item.lastUnsubscribedAt),
    ];
  }
}

/** GET — 依名單目前的狀態與搜尋條件匯出。稽核寫入成功才開始輸出。 */
export async function GET(request: Request) {
  return guardedRoute(request, ["subscribers:view", EXPORT_PERMISSION], "admin.subscribers.export_failed", async () => {
    const foreign = rejectCrossSiteExport(request);
    if (foreign) return foreign;
    const params = new URL(request.url).searchParams;
    // 未帶狀態時與名單相同；不認得的值不可退回預設，否則匯出範圍與預期不同
    const status = params.get("status") || "CONFIRMED";
    if (!isNewsletterSubscriptionStatus(status)) return jsonError("狀態參數不正確", 400);
    const search = params.get("q")?.trim().slice(0, MAX_NEWSLETTER_SEARCH_LENGTH) || undefined;
    const filter = { status, ...(search ? { search } : {}) };
    return auditedCsvExport({
      // 只記狀態條件與筆數；搜尋文字可能就是 Email
      audit: {
        action: "newsletter.subscriptions_exported", resourceType: "newsletter-subscription",
        summary: { affectedCount: await newsletterExport.count(filter), filterStatus: status },
      },
      filenamePrefix: "subscribers",
      header: HEADER,
      rows: toCsvRows(newsletterExport.rows(filter)),
      interruptedEvent: "admin.subscribers.export_interrupted",
    });
  });
}
