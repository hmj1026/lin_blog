import { NextRequest } from "next/server";
import { env } from "@/env";
import { logger } from "@/lib/logger";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { maintenanceOrchestrator } from "@/modules/maintenance";

/**
 * 排程發佈檢查 API
 * 可透過 Vercel Cron Jobs 或外部服務定期呼叫
 * 檢查所有 SCHEDULED 狀態且 publishedAt <= 現在的文章，將其發佈
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  // 驗證 cron secret（防止未授權呼叫）
  const authHeader = request.headers.get("authorization");
  const cronSecret = env.CRON_SECRET;

  if (!cronSecret) {
    logger.error("CRON_SECRET is not configured; rejecting cron request (fail-closed)");
    return new Response("Server misconfiguration", { status: 500 });
  }
  if (authHeader !== `Bearer ${cronSecret}`) {
    return new Response("Unauthorized", { status: 401 });
  }

  const result = await maintenanceOrchestrator.run();
  if (result.published.length > 0) revalidatePublicContent("post.scheduled_published");
  const success = result.failedJobs.length === 0;
  logger.info("maintenance.run_complete", {
    success,
    counts: result.counts,
    failedJobs: result.failedJobs,
  });

  return Response.json({
    success,
    message: success ? "Maintenance completed" : "Maintenance completed with isolated failures",
    published: result.published.map((post) => ({
      id: post.id,
      slug: post.slug,
      scheduledAt: post.publishedAt,
    })),
    maintenance: result.counts,
    failedJobs: result.failedJobs,
  }, { status: success ? 200 : 500 }); // 其餘工作已完成；非 2xx 讓 cron 與監控能察覺失敗。
}

// 也支援 POST 方法（某些 cron 服務使用 POST）
export async function POST(request: NextRequest) {
  return GET(request);
}
