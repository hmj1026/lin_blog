import "../admin.css";
import { SkipLink } from "@/components/skip-link";
import { TrackingGuard } from "@/components/tracking-guard";
import { AdminSidebar } from "@/components/admin/sidebar";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { sessionHasPermission } from "@/lib/rbac";
import { logger } from "@/lib/logger";
import { siteSettingsQueries } from "@/lib/server-queries";
import { buildAdminNavigation } from "@/lib/admin-navigation";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session?.user?.email) {
    redirect("/login");
  }
  const roleId = session.user.roleId;
  if (!roleId) redirect("/login");
  const canAccess = sessionHasPermission(session, "admin:access");
  if (!canAccess) redirect("/login");

  let showAbout = false;
  let siteName: string | undefined;
  try {
    const settings = await siteSettingsQueries.getDefault();
    showAbout = settings?.showAbout ?? false;
    siteName = settings?.siteName?.trim() || undefined;
  } catch {
    // 設定不可用時預設不顯示 About 入口
    logger.error("admin.layout.settings_load_failed", { code: "QUERY_FAILED" });
  }

  const navigationGroups = buildAdminNavigation({
    permissions: session.user.permissions ?? [],
    showAbout,
  });

  // 由公開頁站內換頁進入時，先整頁重新載入移除第三方腳本，之前不渲染任何後台內容
  return (
    <TrackingGuard>
      <div className="admin-layout flex min-h-screen bg-base-50">
        <SkipLink />
        <AdminSidebar
          navigationGroups={navigationGroups}
          siteName={siteName}
          account={{
            email: session.user.email,
            roleName: session.user.roleName ?? "後台使用者",
          }}
        />
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-4 pb-10 pt-20 md:px-8 md:py-6">
          <UploadPermissionProvider canUpload={sessionHasPermission(session, "uploads:write")}>
            <div className="mx-auto max-w-[90rem]">{children}</div>
          </UploadPermissionProvider>
        </main>
      </div>
    </TrackingGuard>
  );
}
