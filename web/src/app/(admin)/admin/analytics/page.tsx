import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DaysFilter } from "@/components/admin/days-filter";
import { SiteViewStats } from "@/components/admin/traffic/site-view-stats";
import { ChannelFilter, SearchConsoleNotice, TrafficOverview } from "@/components/admin/traffic/traffic-overview";
import { DAY_OPTIONS, readDays } from "@/components/admin/traffic/traffic-params";
import { first } from "@/lib/admin-search-params";
import { getSession } from "@/lib/auth";
import { sessionHasPermission } from "@/lib/rbac";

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
  const canAudit = sessionHasPermission(session, "analytics:view_sensitive");
  const filters = Object.fromEntries(Object.entries(params).filter(([key]) => key !== "days" && key !== "post"));

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="流量分析"
        description="資料來源：GA4、Search Console 與站內瀏覽紀錄"
        actions={<>
          <DaysFilter baseUrl="/admin/analytics" currentDays={days} options={DAY_OPTIONS} extraParams={filters} />
          <Suspense key={days} fallback={null}><ChannelFilter params={params} /></Suspense>
        </>}
      />
      {/* key：切換期間要重新讀取 Google，改顯示讀取中；其他條件沿用畫面 */}
      <Suspense key={`google-${days}`} fallback={<p role="status" className="admin-card p-5 text-sm text-base-300">正在讀取 Google 資料…</p>}>
        <TrafficOverview params={params} canAudit={canAudit} />
      </Suspense>
      <Suspense key={`search-${days}`} fallback={null}><SearchConsoleNotice params={params} /></Suspense>
      <Suspense key={`site-${days}`} fallback={<p role="status" className="admin-card p-5 text-sm text-base-300">正在讀取站內瀏覽統計…</p>}>
        <SiteViewStats params={params} canAudit={canAudit} />
      </Suspense>
    </div>
  );
}
