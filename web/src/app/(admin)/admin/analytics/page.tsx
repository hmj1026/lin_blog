import Link from "next/link";
import { AllArticlesView } from "@/components/admin/traffic/all-articles-view";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DaysFilter } from "@/components/admin/days-filter";
import { AdviceRulesForm } from "@/components/admin/traffic/advice-rules-form";
import { SiteViewStats } from "@/components/admin/traffic/site-view-stats";
import { ChannelFilter, SearchConsoleNotice, TrafficOverview } from "@/components/admin/traffic/traffic-overview";
import { DAY_OPTIONS, readDays, readTab, trafficHref } from "@/components/admin/traffic/traffic-params";
import { first } from "@/lib/admin-search-params";
import { getSession } from "@/lib/auth";
import { sessionHasPermission } from "@/lib/rbac";
import { trafficReportQueries } from "@/lib/server-queries";

type Props = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

export default async function AdminTrafficPage({ searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!sessionHasPermission(session, "analytics:view")) return <AdminAccessDenied />;

  const params = Object.fromEntries(
    Object.entries((await searchParams) ?? {}).flatMap(([key, value]) => {
      const single = first(value);
      return single ? [[key, single]] : [];
    })
  );
  const days = readDays(params);
  const tab = readTab(params);
  const canEditPosts = sessionHasPermission(session, "posts:write");
  const canAudit = sessionHasPermission(session, "analytics:view_sensitive");
  const filters = Object.fromEntries(Object.entries(params).filter(([key]) => key !== "days" && key !== "post"));

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="流量分析"
        description="資料來源：GA4、Search Console 與本站瀏覽紀錄（非 GA4）"
        actions={<>
          <DaysFilter baseUrl="/admin/analytics" currentDays={days} options={DAY_OPTIONS} extraParams={filters} />
          {tab === "overview" ? <Suspense key={days} fallback={null}><ChannelFilter params={params} /></Suspense> : null}
        </>}
      />
      <nav aria-label="流量分析檢視" className="flex flex-wrap gap-1 border-b border-line">
        <Link href={trafficHref({ days: String(days) }, {}) as never} aria-current={tab === "overview" ? "page" : undefined} className={`inline-flex min-h-11 items-center border-b-2 px-4 text-sm font-semibold ${tab === "overview" ? "border-brand text-purple" : "border-transparent text-base-300 hover:text-primary"}`}>流量總覽</Link>
        <Link href={trafficHref({ days: String(days) }, { tab: "articles" }) as never} aria-current={tab === "articles" ? "page" : undefined} className={`inline-flex min-h-11 items-center border-b-2 px-4 text-sm font-semibold ${tab === "articles" ? "border-brand text-purple" : "border-transparent text-base-300 hover:text-primary"}`}>全部文章分析</Link>
      </nav>
      {tab === "articles" ? <Suspense key={`articles-${days}`} fallback={<p role="status" className="admin-card p-5 text-sm text-base-300">正在讀取全部文章分析…</p>}><AllArticlesView params={params} canAudit={canAudit} canEditPosts={canEditPosts} /></Suspense> : <>
      {/* key：切換期間要重新讀取 Google，改顯示讀取中；其他條件沿用畫面 */}
      <Suspense key={`google-${days}`} fallback={<p role="status" className="admin-card p-5 text-sm text-base-300">正在讀取 Google 資料…</p>}>
        <TrafficOverview params={params} canAudit={canAudit} canEditPosts={canEditPosts} />
      </Suspense>
      <Suspense key={`search-${days}`} fallback={null}><SearchConsoleNotice params={params} /></Suspense>
      <Suspense key={`site-${days}`} fallback={<p role="status" className="admin-card p-5 text-sm text-base-300">正在讀取本站瀏覽紀錄（非 GA4）…</p>}>
        <SiteViewStats params={params} canAudit={canAudit} />
      </Suspense>
      {sessionHasPermission(session, "settings:manage") ? (
        <details className="admin-card p-5">
          <summary className="cursor-pointer text-lg font-semibold text-primary">調整建議規則</summary>
          <p className="mt-1 text-sm text-base-300">依序判斷，符合第一項就顯示該建議。儲存後立即套用到儀表板與文章表現。</p>
          <AdviceRulesForm initial={await trafficReportQueries.getAdviceRules()} />
        </details>
      ) : null}
      </>}
    </div>
  );
}
