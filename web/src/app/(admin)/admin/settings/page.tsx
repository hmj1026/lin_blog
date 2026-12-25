import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { inquiryQueries, siteSettingsQueries } from "@/lib/server-queries";
import { InquiryNotifyEmailForm } from "@/components/admin/inquiry-notify-email-form";
import { SiteSettingsForm } from "@/components/admin/site-settings-form";
import { SettingsModuleLinks } from "@/components/admin/settings-module-links";
import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { requireAdminPage } from "@/lib/server/require-admin-page";

export default async function AdminSettingsPage() {
  // 頁面帶出不公開的通知信箱，需同時具備後台存取與站點設定權限
  const permissions = await requireAdminPage("settings:manage");
  if (!permissions) return <AdminAccessDenied />;

  const settings = await siteSettingsQueries.getOrCreateDefault();
  const { inquiryNotifyEmail } = await inquiryQueries.getSettings();

  return (
    <div className="space-y-6">
      <AdminPageHeader title="站點設定" />
      <SiteSettingsForm initialSettings={settings} canUpload={permissions.includes("uploads:write")} />
      <InquiryNotifyEmailForm initialEmail={inquiryNotifyEmail ?? ""} />
      <SettingsModuleLinks permissions={permissions} />
    </div>
  );
}
