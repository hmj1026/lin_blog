import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk } from "@/lib/api-utils";
import { analyticsQueries } from "@/lib/server-queries";
import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/analytics/stats - 取得 Dashboard 統計數據
 */
export async function GET(request: NextRequest) {
  return guardedRoute(request, "analytics:view", "admin.analytics.stats.list_failed", async () => {
    const { searchParams } = new URL(request.url);
    // days 的上下界（1~90）由 analytics use case 中的 domain clampInt 統一把關（SSOT），此處無需重複做邊界檢查
    const days = parseInt(searchParams.get("days") || "7", 10);
    const data = await analyticsQueries.getDashboardStats({ days });
    return jsonOk(data);
  });
}
