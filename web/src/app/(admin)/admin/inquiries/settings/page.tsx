import { AdminAccessDenied } from "@/components/admin/admin-access-denied";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { InquirySettingsClient } from "@/components/admin/inquiry-settings-client";
import { InquiryTabs } from "@/components/admin/inquiry-tabs";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { inquiryQueries, siteSettingsQueries } from "@/lib/server-queries";

export const dynamic = "force-dynamic";

export default async function AdminInquirySettingsPage() {
  const permissions = await requireAdminPage("settings:manage");
  if (!permissions) return <AdminAccessDenied />;

  const [site, settings, form, notification] = await Promise.all([
    siteSettingsQueries.getOrCreateDefault(),
    inquiryQueries.getSettings(),
    inquiryQueries.getFormAvailability(),
    inquiryQueries.notificationStatus(),
  ]);

  return (
    <div className="space-y-6">
      <AdminPageHeader title="合作聯絡表單設定" />
      <InquiryTabs current="/admin/inquiries/settings" permissions={permissions} />
      <InquirySettingsClient
        formReasons={form.reasons}
        notificationReasons={notification.reasons}
        hasNotifyEmail={Boolean(settings.inquiryNotifyEmail)}
        initial={{
          showContact: site.showContact,
          contactTitle: site.contactTitle ?? "",
          contactDesc: site.contactDesc ?? "",
          showContactForm: settings.showContactForm,
          contactSuccessMessage: settings.contactSuccessMessage ?? "",
          inquiryNotifyEnabled: settings.inquiryNotifyEnabled,
        }}
      />
    </div>
  );
}
