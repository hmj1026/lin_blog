import { z } from "zod";
import { jsonError } from "@/lib/api-utils";
import type { CsvValue } from "@/lib/csv";
import { formatTaipeiDateTime } from "@/lib/format";
import { auditedCsvExport, rejectCrossSiteExport } from "@/lib/server/admin-export";
import { EXPORT_PERMISSION, guardedRoute } from "@/lib/server/guarded-route";
import { readLimitedJson } from "@/lib/server/read-limited-json";
import { newsletterExport, type NewsletterSubscriptionListItem } from "@/modules/newsletter";
import {
  MAX_NEWSLETTER_SEARCH_LENGTH,
  NEWSLETTER_STATUS_LABELS,
  isNewsletterSubscriptionStatus,
  newsletterPlacementLabel,
} from "@/modules/newsletter/client";

// 公開快取不受影響：匯出只讀取訂閱資料

export const dynamic = "force-dynamic";

const HEADER = ["Email", "姓名", "狀態", "同意版本", "訂閱位置", "申請時間", "確認時間", "取消時間"];
const MAX_BODY_BYTES = 4096;

// 嚴格比對欄位：拼錯的條件不可被忽略，否則匯出範圍比預期大
const bodySchema = z.strictObject({ status: z.string().optional(), q: z.string().optional() });

const time = (value: Date | null) => (value ? formatTaipeiDateTime(value) : "");

async function* toCsvRows(items: AsyncIterable<NewsletterSubscriptionListItem>): AsyncGenerator<CsvValue[]> {
  for await (const item of items) {
    yield [
      item.email, item.name, NEWSLETTER_STATUS_LABELS[item.status], item.consentNoticeVersion,
      newsletterPlacementLabel(item.placement), time(item.requestedAt), time(item.confirmedAt), time(item.lastUnsubscribedAt),
    ];
  }
}

/**
 * POST — 依名單目前的狀態與搜尋條件匯出；搜尋字串可能是 Email，不放在網址。
 * 稽核寫入成功才開始輸出。
 */
export async function POST(request: Request) {
  return guardedRoute(request, ["subscribers:view", EXPORT_PERMISSION], "admin.subscribers.export_failed", async () => {
    const foreign = rejectCrossSiteExport(request);
    if (foreign) return foreign;
    const body = bodySchema.safeParse(await readLimitedJson(request, MAX_BODY_BYTES));
    if (!body.success) return jsonError("篩選條件不正確", 400);
    // 未帶狀態時與名單相同；不認得的值不可退回預設，否則匯出範圍與預期不同
    const status = body.data.status || "CONFIRMED";
    if (!isNewsletterSubscriptionStatus(status)) return jsonError("狀態參數不正確", 400);
    const search = body.data.q?.trim().slice(0, MAX_NEWSLETTER_SEARCH_LENGTH) || undefined;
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
