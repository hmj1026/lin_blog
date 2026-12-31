import { notFound } from "next/navigation";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { InquiryDetailClient } from "@/components/admin/inquiry-detail-client";
import Link from "next/link";
import { buttonStyles } from "@/components/ui/button-styles";
import { ApiException } from "@/lib/errors";
import { formatTaipeiDate, formatTaipeiDateTime } from "@/lib/format";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { inquiryQueries } from "@/lib/server-queries";
import { describeInquiryDetails } from "@/modules/inquiries/client";

export const dynamic = "force-dynamic";

/** 不存在或已到期時回 404；其他錯誤往外拋。 */
async function load(id: string) {
  try {
    return await inquiryQueries.detail(id);
  } catch (error) {
    if (error instanceof ApiException && error.status === 404) notFound();
    throw error;
  }
}

export default async function AdminInquiryPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdminPage("inquiries:manage"))) return <AdminAccessDenied />;

  const [record, notification] = await Promise.all([load((await params).id), inquiryQueries.notificationStatus()]);

  return (
    <div className="space-y-6">
      <AdminPageHeader title="聯絡詳情" actions={<Link href="/admin/inquiries" className={buttonStyles({ variant: "secondary", size: "sm" })}>返回收件</Link>} />
      <InquiryDetailClient
        key={record.id}
        notificationActive={notification.active}
        inquiry={{
          id: record.id,
          name: record.name,
          email: record.email,
          typeName: record.typeName,
          message: record.message,
          details: describeInquiryDetails(record.details),
          note: record.note,
          status: record.status,
          receivedAt: formatTaipeiDateTime(record.createdAt).slice(0, 16),
          purgeDate: formatTaipeiDate(record.expiresAt),
          updatedAt: record.updatedAt.toISOString(),
          deleted: Boolean(record.deletedAt),
          notifyStatus: record.notifyStatus,
        }}
      />
    </div>
  );
}
