import Link from "next/link";
import type { HomepageHealth } from "@/lib/server/homepage-health";

/** 儀表板的首頁健康提醒；`"error"` 代表讀取失敗，只影響這個區塊。 */
export function DashboardHomepageHealth({ health }: { health: HomepageHealth | "error" }) {
  return (
    <section aria-labelledby="homepage-health-heading" className="space-y-3 admin-card p-5">
      <h2 id="homepage-health-heading" className="text-lg font-semibold text-primary">首頁健康提醒</h2>
      {health === "error" ? (
        <p role="alert" className="text-sm text-danger">首頁健康提醒暫時無法讀取，請重新整理頁面。</p>
      ) : (
        <>
          <p className="text-sm text-base-300">依已發布的首頁設定判斷，尚未發布的草稿不列入。</p>
          {health.preparation ? (
            <p className="text-sm text-base-300">切換版型前的準備項目：啟用中的版型不使用共用首頁設定，以下項目不影響目前的網站。</p>
          ) : null}
          {health.notices.length === 0 ? <p className="text-sm text-primary">沒有需要你處理的首頁項目。</p> : (
            <ul className="space-y-1 text-sm text-primary">
              {health.notices.map(({ key, message, href, action }) => (
                <li key={key} className="flex min-h-11 flex-wrap items-center justify-between gap-2">
                  <span>{message}</span>
                  <Link href={href as Parameters<typeof Link>[0]["href"]} className="underline underline-offset-4">{action}</Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
