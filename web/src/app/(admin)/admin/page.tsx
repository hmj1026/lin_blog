import { Suspense } from "react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DashboardTodo, type PostWork } from "@/components/admin/dashboard-todo";
import { DashboardTraffic } from "@/components/admin/traffic/dashboard-traffic";
import { getSession } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { sessionHasPermission } from "@/lib/rbac";
import { parseDate } from "@/lib/admin-search-params";
import { formatTaipeiDate } from "@/lib/format";
import { auditQueries, inquiryQueries, postsQueries } from "@/lib/server-queries";
import { getHomepageHealth } from "@/lib/server/storefront";

const POST_WORK = [
  { label: "篇草稿", type: "ARTICLE", status: "DRAFT", href: "/admin/posts?status=DRAFT" },
  { label: "篇排程", type: "ARTICLE", status: "SCHEDULED", href: "/admin/posts?status=SCHEDULED" },
  { label: "篇有未發布的變更", type: "ARTICLE", pending: true, href: "/admin/posts?pending=true" },
  { label: "件案例草稿", type: "CASE", status: "DRAFT", href: "/admin/cases?status=DRAFT" },
  { label: "件案例排程", type: "CASE", status: "SCHEDULED", href: "/admin/cases?status=SCHEDULED" },
  { label: "件案例有未發布的變更", type: "CASE", pending: true, href: "/admin/cases?pending=true" },
] as const;

/** 文章與案例的列表頁分開，因此分別計數，連結後的筆數才會相同。 */
const countPostWork = (): Promise<PostWork[]> => Promise.all(POST_WORK.map(async ({ label, href, ...filters }) => {
  const { pagination } = await postsQueries.listAdminPosts({ ...filters, deleted: false, sort: "updated-desc", page: 1, pageSize: 1 });
  return { label, href, count: pagination.total };
}));

/** 近 7 個台北日曆日（含今天）；日期與連結相同，開啟後的筆數才會一致。 */
async function countRecentHighRisk() {
  const now = Date.now();
  const from = formatTaipeiDate(new Date(now - 6 * 86_400_000));
  const to = formatTaipeiDate(new Date(now));
  const count = await auditQueries.countAuditEvents({ since: parseDate(from), until: parseDate(to, true), level: "high" });
  return { count, from, to, href: `/admin/audit?${new URLSearchParams({ from, to, level: "high" })}` };
}

export default async function AdminDashboardPage() {
  const session = await getSession();
  // 各區塊屬於不同權限：具備權限才查詢與呈現，避免向只有 admin:access 的角色洩露數據
  const canEnter = sessionHasPermission(session, "admin:access");
  const [health, unread, posts, highRisk] = await Promise.all([
    // 讀取失敗只讓提醒顯示錯誤，不影響整個儀表板
    getHomepageHealth(canEnter ? session?.user?.permissions ?? [] : []).catch(() => {
      logger.error("admin.dashboard.homepage_health_failed", { code: "QUERY_FAILED" });
      return "error" as const;
    }),
    canEnter && sessionHasPermission(session, "inquiries:manage") ? inquiryQueries.unreadSummary() : null,
    sessionHasPermission(session, "posts:write") ? countPostWork() : null,
    canEnter && sessionHasPermission(session, "audit:view") ? countRecentHighRisk().catch(() => {
      logger.error("admin.dashboard.high_risk_failed", { code: "QUERY_FAILED" });
      return "error" as const;
    }) : null,
  ]);

  return (
    <div className="space-y-6">
      <AdminPageHeader title="儀表板" description="今天要處理的事，以及最近的流量重點" />
      <DashboardTodo unread={unread} health={health} posts={posts} highRisk={highRisk} />
      {sessionHasPermission(session, "analytics:view") ? (
        <Suspense fallback={<p role="status" className="admin-card p-5 text-sm text-base-300">正在讀取 Google 資料…</p>}>
          <DashboardTraffic />
        </Suspense>
      ) : null}
    </div>
  );
}
