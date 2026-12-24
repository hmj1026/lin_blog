import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { inquiryQueries, siteSettingsQueries } from "@/lib/server-queries";
import { InquiryNotifyEmailForm } from "@/components/admin/inquiry-notify-email-form";
import { SiteSettingsForm } from "@/components/admin/site-settings-form";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { roleHasPermission } from "@/lib/rbac";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";

export default async function AdminSettingsPage() {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return <AdminAccessDenied />;
  if (!(await roleHasPermission(session.user.roleId, "settings:manage"))) return <AdminAccessDenied />;

  const settings = await siteSettingsQueries.getOrCreateDefault();
  const { inquiryNotifyEmail } = await inquiryQueries.getSettings();

  return (
    <div className="space-y-6">
      <AdminPageHeader title="站點設定" />
      <SiteSettingsForm initialSettings={settings} canUpload={await roleHasPermission(session.user.roleId, "uploads:write")} />
      <InquiryNotifyEmailForm initialEmail={inquiryNotifyEmail ?? ""} />
    </div>
  );
}
