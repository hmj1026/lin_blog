import Link from "next/link";
import type { ReactNode } from "react";
import type { HomepageHealth } from "@/lib/server/storefront";

type Href = Parameters<typeof Link>[0]["href"];
const LINK = "inline-flex min-h-11 items-center font-semibold underline underline-offset-4 md:min-h-8";

export type PostWork = { label: string; count: number; href: string };

type DashboardTodoProps = {
  /** 沒有對應權限的項目不提供，也不顯示。 */
  unread: { total: number; latest: Array<{ typeName: string }> } | null;
  /** `"error"` 代表讀取失敗，只影響這個項目。 */
  health: HomepageHealth | "error" | null;
  posts: PostWork[] | null;
  /** 近 7 天（台北時間，含今天）的高風險操作；`href` 帶相同期間與等級。`"error"` 代表讀取失敗。 */
  highRisk: { count: number; from: string; to: string; href: string } | "error" | null;
};

function TodoItem({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 flex-1 space-y-1 text-sm text-primary max-md:border-t max-md:border-line max-md:pt-4 max-md:first:border-0 max-md:first:pt-0 md:border-l md:border-line md:pl-5 md:first:border-0 md:first:pl-0">
      <h3 id={id} className="font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function HealthNotices({ health }: { health: HomepageHealth | "error" }) {
  if (health === "error") return <p role="alert" className="text-danger">首頁提醒暫時無法讀取，請重新整理頁面。</p>;
  if (health.notices.length === 0) return <p className="text-base-300">沒有需要你處理的首頁項目</p>;
  return (
    <>
      <p className="text-xs text-base-300">
        {health.preparation ? "切換版型前的準備項目，不影響目前的網站。" : null}依已發布的首頁設定判斷
      </p>
      <ul>
        {health.notices.map(({ key, message, href, action }) => (
          <li key={key} className="flex flex-wrap items-center gap-x-3">
            <span>{message}</span>
            <Link href={href as Href} className={LINK}>{action}</Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** 今天要處理的事；合作聯絡只顯示邀約類型，不含任何訪客資料。 */
export function DashboardTodo({ unread, health, posts, highRisk }: DashboardTodoProps) {
  if (!unread && !health && !posts && !highRisk) return null;
  const pending = posts?.filter(({ count }) => count > 0) ?? [];
  const types = [...new Set(unread?.latest.map(({ typeName }) => typeName))];

  return (
    <section aria-labelledby="dashboard-todo" className="admin-card p-5">
      <h2 id="dashboard-todo" className="text-lg font-semibold text-primary">待處理</h2>
      <div className="mt-4 flex flex-col gap-4 md:flex-row md:gap-5">
        {unread ? (
          <TodoItem id="todo-inquiries" title="合作聯絡">
            {unread.total === 0 ? <p className="text-base-300">沒有未讀聯絡</p> : (
              <>
                <p>{unread.total} 筆未讀，最新為：{types.join("、")}</p>
                <Link href={"/admin/inquiries?status=UNREAD" as Href} className={LINK}>查看未讀聯絡</Link>
              </>
            )}
          </TodoItem>
        ) : null}
        {health ? <TodoItem id="todo-homepage" title="首頁提醒"><HealthNotices health={health} /></TodoItem> : null}
        {posts ? (
          <TodoItem id="todo-posts" title="待發布內容">
            {pending.length === 0 ? <p className="text-base-300">沒有草稿、排程或未發布的變更</p> : (
              <ul className="flex flex-wrap gap-x-4">
                {pending.map(({ label, count, href }) => <li key={href}><Link href={href as Href} className={LINK}>{count} {label}</Link></li>)}
              </ul>
            )}
          </TodoItem>
        ) : null}
        {highRisk ? (
          <TodoItem id="todo-high-risk" title="高風險操作">
            {highRisk === "error" ? <p role="alert" className="text-danger">高風險操作暫時無法讀取，請重新整理頁面。</p> : (
              <>
                <p className="text-base-300">近 7 天（台北時間 {highRisk.from} 至 {highRisk.to}）</p>
                <Link href={highRisk.href as Href} className={LINK}>{highRisk.count} 筆高風險操作</Link>
              </>
            )}
          </TodoItem>
        ) : null}
      </div>
    </section>
  );
}
