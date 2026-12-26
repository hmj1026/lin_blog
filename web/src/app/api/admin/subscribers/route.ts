import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { newsletterQueries } from "@/lib/server-queries";
import { DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE, MAX_NEWSLETTER_SEARCH_LENGTH } from "@/modules/newsletter/client";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/** 後台名單預設頁碼；每頁筆數與上限由 newsletter application 統一定義（SSOT） */
const DEFAULT_PAGE = 1;

/** 嚴格十進位驗證：整串必須是數字（拒絕 `1junk` 這類寬鬆 parseInt 結果），非法值退回預設。 */
function parsePositiveInt(raw: string | null, fallback: number): number {
  if (raw === null || !/^\d+$/.test(raw)) return fallback;
  const value = parseInt(raw, 10);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

/**
 * GET /api/admin/subscribers - 取得後台訂閱關係名單（有界分頁 + 姓名/Email 搜尋）
 *
 * 僅 `subscribers:view` 權限（預設僅 ADMIN）可存取；回應只包含安全 DTO 欄位，
 * 未授權時不得回傳任何訂閱者資料或總筆數。
 */
export async function GET(request: NextRequest) {
  return guardedRoute(request, "subscribers:view", "admin.subscribers.error", async () => {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("q")?.trim().slice(0, MAX_NEWSLETTER_SEARCH_LENGTH) || undefined;
    const status = searchParams.get("status")?.trim() || undefined;
    const page = parsePositiveInt(searchParams.get("page"), DEFAULT_PAGE);
    const pageSize = parsePositiveInt(searchParams.get("pageSize"), DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE);

    const [result, counts, growth] = await Promise.all([
      newsletterQueries.listSubscriptions({ search, status, page, pageSize }),
      newsletterQueries.countSubscriptionsByStatus(),
      newsletterQueries.countSubscriberGrowth(),
    ]);

    // 回傳 use case 實際生效（已夾限）的 page / pageSize，而非使用者請求的原始值，
    // 避免 consumer 依請求值（例如 pageSize=9999）計算出錯誤的分頁總數。
    return jsonOk({
      items: result.items,
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      status: result.status,
      counts,
      growth,
    });
  });
}
