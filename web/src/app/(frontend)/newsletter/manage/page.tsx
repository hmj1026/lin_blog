import type { Metadata } from "next";
import { NewsletterManagementClient } from "@/components/newsletter-management-client";
import { logger } from "@/lib/logger";
import { newsletterQueries } from "@/lib/server-queries";

export const metadata: Metadata = { title: "管理 Newsletter 訂閱" };

// 版面含資料庫讀取，不可在 build 預先產生（ADR-0008）
export const dynamic = "force-dynamic";

/** Newsletter 管理 GET 頁；即使停止招募，既有 token 仍可執行取消。 */
export default async function NewsletterManagePage() {
  let acquisitionAvailable = false;
  try {
    acquisitionAvailable = (await newsletterQueries.getManagementState()) === "available";
  } catch {
    logger.error("newsletter.management_state_failed", { code: "QUERY_FAILED" });
  }

  return (
    <main className="section-shell py-12 sm:py-20">
      <div className="mx-auto max-w-xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-600">Newsletter</p>
        <h1 className="mt-2 font-display text-3xl text-primary sm:text-4xl">管理你的訂閱</h1>
        <p className="mt-3 mb-8 text-base leading-7 text-base-300">你可以取消訂閱，或重新申請一枚短效管理連結。</p>
        <NewsletterManagementClient acquisitionAvailable={acquisitionAvailable} />
        <noscript><p className="mt-5 text-sm text-rose-700">請啟用 JavaScript，才能從安全連結讀取 token 並明確送出取消。</p></noscript>
      </div>
    </main>
  );
}
