import Link from "next/link";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { InquiryExportButton } from "@/components/admin/inquiry-export-button";
import { InquiryList } from "@/components/admin/inquiry-list";
import { InquiryTabs } from "@/components/admin/inquiry-tabs";
import { SyncUnreadInquiries } from "@/components/admin/unread-inquiries";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { inquiryQueries } from "@/lib/server-queries";
import { loadUnreadInquiries } from "@/lib/server/unread-inquiries";
import { toInquiryFilter } from "@/modules/inquiries";
import { INQUIRY_STATUS_LABELS, INQUIRY_STATUSES } from "@/modules/inquiries/client";

export const dynamic = "force-dynamic";

type Props = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function AdminInquiriesPage({ searchParams }: Props) {
  const permissions = await requireAdminPage("inquiries:manage");
  if (!permissions) return <AdminAccessDenied />;

  const query = (await searchParams) ?? {};
  const filter = toInquiryFilter({ status: first(query.status), typeId: first(query.type) });
  const deleted = first(query.deleted) === "1";
  const [result, types, lastPurgedAt, unread] = await Promise.all([
    inquiryQueries.list({ ...filter, deleted, page: Number(first(query.page) ?? 1) }),
    inquiryQueries.listTypes(),
    inquiryQueries.lastPurgedAt(),
    loadUnreadInquiries(),
  ]);

  const filterParams = new URLSearchParams();
  if (filter.status) filterParams.set("status", filter.status);
  if (filter.typeId) filterParams.set("type", filter.typeId);
  const href = (change: Record<string, string>) => {
    const params = new URLSearchParams(filterParams);
    if (deleted) params.set("deleted", "1");
    for (const [key, value] of Object.entries(change)) params.set(key, value);
    return `/admin/inquiries?${params}` as never;
  };

  return (
    <div className="space-y-6">
      <SyncUnreadInquiries count={unread} />
      <AdminPageHeader title="合作聯絡" actions={!deleted && permissions.includes("exports:download")
        ? <InquiryExportButton query={filterParams.toString()} />
        : null} />
      <InquiryTabs current="/admin/inquiries" permissions={permissions} />

      {/* key：切換篩選連結後讓欄位回到網址上的值 */}
      <form key={`${filterParams}`} method="get" action="/admin/inquiries" className="flex flex-wrap items-end gap-3">
        {deleted ? <input type="hidden" name="deleted" value="1" /> : null}
        <label className="grid gap-1 text-sm font-semibold text-primary">
          狀態
          <select name="status" className="admin-input" defaultValue={filter.status ?? ""}>
            <option value="">全部</option>
            {INQUIRY_STATUSES.map((status) => <option key={status} value={status}>{INQUIRY_STATUS_LABELS[status]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold text-primary">
          邀約類型
          <select name="type" className="admin-input" defaultValue={filter.typeId ?? ""}>
            <option value="">全部</option>
            {types.map((type) => <option key={type.id} value={type.id}>{type.name}{type.deletedAt ? "（已刪除）" : ""}</option>)}
          </select>
        </label>
        <Button type="submit" variant="secondary">套用篩選</Button>
        <Link href={(deleted ? "/admin/inquiries" : "/admin/inquiries?deleted=1") as never} className={buttonStyles({ variant: "ghost" })}>
          {deleted ? "返回收件" : "已刪除"}
        </Link>
      </form>

      <p className="text-sm text-base-300">{deleted ? "已刪除" : "符合條件"}：{result.total} 筆</p>
      <InquiryList items={result.items} deleted={deleted} lastPurgedAt={lastPurgedAt} />

      {result.totalPages > 1 ? (
        <nav aria-label="分頁" className="flex items-center gap-3 text-sm">
          {result.page > 1 ? <Link href={href({ page: String(result.page - 1) })} className={buttonStyles({ variant: "secondary", size: "sm" })}>上一頁</Link> : null}
          <span>第 {result.page}／{result.totalPages} 頁</span>
          {result.page < result.totalPages ? <Link href={href({ page: String(result.page + 1) })} className={buttonStyles({ variant: "secondary", size: "sm" })}>下一頁</Link> : null}
        </nav>
      ) : null}
    </div>
  );
}
