import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { IRREVERSIBLE_NOTICES, IrreversibleNotice } from "@/components/admin/irreversible-notice";
import { AUDIT_RETENTION_DAYS } from "@/modules/audit";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { roleHasPermission } from "@/lib/rbac";
import { auditQueries } from "@/lib/server-queries";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminTable } from "@/components/admin/table";
import { Pagination } from "@/components/pagination";
import { CsvExportButton } from "@/components/admin/csv-export-button";
import { buttonStyles } from "@/components/ui/button-styles";
import { formatTaipeiDateTime } from "@/lib/format";
import { first, parseDate } from "@/lib/admin-search-params";

type Props = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

/** 具專用 audit:view 權限、URL 篩選與 bounded pagination 的活動紀錄頁。 */
export default async function AdminAuditPage({ searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!(await roleHasPermission(session.user.roleId, "audit:view"))) return <AdminAccessDenied />;

  const canExport = await roleHasPermission(session.user.roleId, "exports:download");

  const params = (await searchParams) ?? {};
  const from = first(params.from);
  const to = first(params.to);
  const actor = first(params.actor)?.trim().slice(0, 100) || undefined;
  const resource = first(params.resource)?.trim().slice(0, 100) || undefined;
  const rawPage = Number(first(params.page));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const result = await auditQueries.listAuditEvents({
    page,
    pageSize: 20,
    since: parseDate(from),
    until: parseDate(to, true),
    actor,
    resource,
  });
  const queryParams = Object.fromEntries(Object.entries({ from, to, actor, resource }).filter((entry): entry is [string, string] => Boolean(entry[1])));

  return <div className="space-y-6">
    <AdminPageHeader title="活動紀錄" section="系統管理" description="記錄高風險管理操作；摘要不保存密碼、token 或完整內容。" />
    <IrreversibleNotice>{IRREVERSIBLE_NOTICES.auditRetention(AUDIT_RETENTION_DAYS)}</IrreversibleNotice>
    <form method="get" aria-label="活動紀錄篩選" className="grid gap-3 admin-card p-4 sm:grid-cols-2 xl:grid-cols-5">
      <label className="grid gap-1 text-sm font-semibold">起日<input type="date" name="from" defaultValue={from ?? ""} className="admin-input" /></label>
      <label className="grid gap-1 text-sm font-semibold">迄日<input type="date" name="to" defaultValue={to ?? ""} className="admin-input" /></label>
      <label className="grid gap-1 text-sm font-semibold">Actor<input name="actor" defaultValue={actor ?? ""} className="admin-input" /></label>
      <label className="grid gap-1 text-sm font-semibold">Resource<input name="resource" defaultValue={resource ?? ""} className="admin-input" /></label>
      <div className="flex items-end"><button type="submit" className={buttonStyles({ variant: "primary" })}>套用篩選</button></div>
    </form>
    <section className="space-y-4 admin-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-base-300">共 {result.total} 筆，第 {result.page} / {result.totalPages} 頁</p>
        {canExport ? (
          <CsvExportButton href="/api/admin/audit/export" body={queryParams} title="匯出活動紀錄"
            description="依目前套用的篩選匯出，含操作者與資源識別碼。下載後的檔案無法收回，也不會自動清除；這次匯出會記入活動紀錄。"
            fallbackFilename="audit.csv" />
        ) : null}
      </div>
      <AdminTable ariaLabel="活動紀錄資料表">
        <thead className="bg-base-100 text-left text-base-300"><tr><th className="px-4 py-3">時間</th><th className="px-4 py-3">Actor</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">Resource</th><th className="px-4 py-3">安全摘要</th></tr></thead>
        <tbody>{result.items.map((event) => <tr key={event.id} className="border-t border-line"><td className="px-4 py-3 whitespace-nowrap">{formatTaipeiDateTime(event.createdAt)}</td><td className="px-4 py-3">{event.actorId}</td><td className="px-4 py-3 font-semibold">{event.action}</td><td className="px-4 py-3">{event.resourceType} / {event.resourceId}</td><td className="px-4 py-3 font-mono text-xs break-all">{JSON.stringify(event.summary)}</td></tr>)}</tbody>
      </AdminTable>
      {result.items.length === 0 ? <p className="text-center text-sm text-base-300">找不到符合條件的活動紀錄</p> : null}
      <Pagination currentPage={result.page} totalPages={result.totalPages} baseUrl="/admin/audit" queryParams={queryParams} />
    </section>
  </div>;
}
