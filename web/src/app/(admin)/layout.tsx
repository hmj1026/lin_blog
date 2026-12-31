import "../admin.css";
import { SkipLink } from "@/components/skip-link";
import { StaffBrowserMarker } from "@/components/admin/staff-browser-marker";
import { AdminSectionTabs } from "@/components/admin/admin-section-tabs";
import { AdminSidebar } from "@/components/admin/sidebar";
import { UnreadInquiriesProvider } from "@/components/admin/unread-inquiries";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { sessionHasPermission } from "@/lib/rbac";
import { logger } from "@/lib/logger";
import { siteSettingsQueries } from "@/lib/server-queries";
import { loadUnreadInquiries } from "@/lib/server/unread-inquiries";
import { buildAdminNavigation } from "@/lib/admin-navigation";

export const dynamic = "force-dynamic";

/** 讀取失敗時只記錄，側欄改用預設站名。 */
async function loadSiteName() {
  try {
    return (await siteSettingsQueries.getDefault())?.siteName?.trim() || undefined;
  } catch {
    logger.error("admin.layout.settings_load_failed", { code: "QUERY_FAILED" });
  }
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session?.user?.email) {
    redirect("/login");
  }
  const roleId = session.user.roleId;
  if (!roleId) redirect("/login");
  const canAccess = sessionHasPermission(session, "admin:access");
  if (!canAccess) redirect("/login");

  const permissions = session.user.permissions ?? [];
  const [siteName, unreadInquiries] = await Promise.all([
    loadSiteName(),
    permissions.includes("inquiries:manage") ? loadUnreadInquiries() : null,
  ]);
  const sections = buildAdminNavigation(permissions, unreadInquiries);

  // 第三方追蹤排除與站內換頁重載由根版面的 AnalyticsLoader 統一處理
  return (
    <div className="admin-layout flex min-h-screen bg-base-50">
      <StaffBrowserMarker />
      <SkipLink />
      <AdminSidebar
        sections={sections}
        siteName={siteName}
        account={{
          email: session.user.email,
          roleName: session.user.roleName ?? "後台使用者",
        }}
      />
      <div className="min-w-0 flex-1 px-4 pb-10 pt-20 md:px-8 md:py-6">
        <div className="mx-auto max-w-[90rem]">
          <AdminSectionTabs sections={sections} />
          <main id="main-content" tabIndex={-1}>
            <UploadPermissionProvider canUpload={sessionHasPermission(session, "uploads:write")}>
              <UnreadInquiriesProvider count={unreadInquiries}>{children}</UnreadInquiriesProvider>
            </UploadPermissionProvider>
          </main>
        </div>
      </div>
    </div>
  );
}
