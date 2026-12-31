import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { IRREVERSIBLE_NOTICES, IrreversibleNotice } from "@/components/admin/irreversible-notice";
import { AUDIT_LEVELS, AUDIT_LEVEL_LABELS, AUDIT_RESOURCE_OPTIONS, AUDIT_RETENTION_DAYS } from "@/modules/audit";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { roleHasPermission } from "@/lib/rbac";
import { auditQueries } from "@/lib/server-queries";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AuditActorSummaryList } from "@/components/admin/audit-actor-summary";
import { AuditEventList } from "@/components/admin/audit-event-list";
import { Pagination } from "@/components/pagination";
import { CsvExportButton } from "@/components/admin/csv-export-button";
import { buttonStyles } from "@/components/ui/button-styles";
import { first, parseDate } from "@/lib/admin-search-params";

type Props = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

const FIELD = "grid min-w-0 gap-1 text-sm font-semibold";
const INPUT = "admin-input min-h-11 w-full min-w-0";

/** 具專用 audit:view 權限、URL 篩選與 bounded pagination 的活動紀錄頁。 */
export default async function AdminAuditPage({ searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!(await roleHasPermission(session.user.roleId, "audit:view"))) return <AdminAccessDenied />;

  const canExport = await roleHasPermission(session.user.roleId, "exports:download");

  const params = (await searchParams) ?? {};
  const text = (key: string) => first(params[key])?.trim().slice(0, 100) || undefined;
  const from = first(params.from);
  const to = first(params.to);
  const actor = text("actor");
  // 舊網址的文字篩選；畫面改用內容類型選單
  const resource = text("resource");
  const type = AUDIT_RESOURCE_OPTIONS.find(({ value }) => value === first(params.type))?.value;
  const level = AUDIT_LEVELS.find((value) => value === first(params.level));
  const rawPage = Number(first(params.page));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const period = { since: parseDate(from), until: parseDate(to, true) };
  const [result, actors] = await Promise.all([
    auditQueries.listAuditEvents({
      page, pageSize: 20, ...period, actor, resource, type, level, permissions: session.user.permissions ?? [],
    }),
    auditQueries.listActorSummary(period),
  ]);
  const queryParams = Object.fromEntries(Object.entries({ from, to, actor, resource, type, level }).filter((entry): entry is [string, string] => Boolean(entry[1])));
  const filtered = Object.keys(queryParams).length > 0;
  const listedActor = !actor || actors.some(({ actorId }) => actorId === actor);

  return <div className="space-y-6">
    <AdminPageHeader title="活動紀錄" section="系統管理" description="誰在什麼時候做了什麼；風險等級由系統判定，紀錄不含密碼與完整內容。" />
    <IrreversibleNotice>{IRREVERSIBLE_NOTICES.auditRetention(AUDIT_RETENTION_DAYS)}</IrreversibleNotice>
    {/* key：切換篩選連結後讓欄位回到網址上的值 */}
    <form key={JSON.stringify(queryParams)} method="get" action="/admin/audit" aria-label="活動紀錄篩選" className="grid gap-3 admin-card p-4 sm:grid-cols-2 xl:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
      <label className={FIELD}>起日<input type="date" name="from" defaultValue={from ?? ""} className={INPUT} /></label>
      <label className={FIELD}>迄日<input type="date" name="to" defaultValue={to ?? ""} className={INPUT} /></label>
      <label className={FIELD}>操作者
        <select name="actor" defaultValue={actor ?? ""} className={INPUT}>
          <option value="">全部</option>
          {listedActor ? null : <option value={actor}>{actor}</option>}
          {actors.map(({ actorId, actorName }) => <option key={actorId} value={actorId}>{actorName}</option>)}
        </select>
      </label>
      <label className={FIELD}>內容類型
        <select name="type" defaultValue={type ?? ""} className={INPUT}>
          <option value="">全部</option>
          {AUDIT_RESOURCE_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className={FIELD}>風險等級
        <select name="level" defaultValue={level ?? ""} className={INPUT}>
          <option value="">全部</option>
          {AUDIT_LEVELS.map((value) => <option key={value} value={value}>{AUDIT_LEVEL_LABELS[value]}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap items-end gap-2 self-end">
        <button type="submit" className={buttonStyles({ variant: "primary" })}>套用篩選</button>
        {filtered ? <Link href={"/admin/audit" as never} className={buttonStyles({ variant: "ghost" })}>清除</Link> : null}
      </div>
      {resource ? (
        <p className="text-sm text-base-300 sm:col-span-full">
          <input type="hidden" name="resource" value={resource} />另外只顯示對象代號包含「{resource}」的紀錄，按「清除」可移除。
        </p>
      ) : null}
    </form>
    <AuditActorSummaryList actors={actors} current={actor}
      hrefOf={(actorId) => `/admin/audit?${new URLSearchParams({ ...queryParams, actor: actorId })}`} />
    <section className="space-y-4 admin-card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-base-300">共 {result.total} 筆，第 {result.page} / {result.totalPages} 頁</p>
        {canExport ? (
          <CsvExportButton href="/api/admin/audit/export" body={queryParams} title="匯出活動紀錄"
            description="依目前套用的篩選匯出，含操作者姓名與內容識別碼。下載後的檔案無法收回，也不會自動清除；這次匯出會記入活動紀錄。"
            fallbackFilename="audit.csv" />
        ) : null}
      </div>
      {result.items.length > 0 ? <AuditEventList items={result.items} /> : (
        <p className="text-center text-sm text-base-300">{filtered ? "找不到符合條件的活動紀錄，請調整或清除篩選" : "目前沒有活動紀錄"}</p>
      )}
      <Pagination currentPage={result.page} totalPages={result.totalPages} baseUrl="/admin/audit" queryParams={queryParams} />
    </section>
  </div>;
}
