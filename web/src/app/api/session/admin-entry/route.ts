import { handleApiError, jsonOk } from "@/lib/api-utils";
import { getSession } from "@/lib/auth";
import { sessionHasPermission } from "@/lib/rbac";
import { privateNoStore } from "@/lib/server/private-no-store";

export const dynamic = "force-dynamic";

/**
 * GET /api/session/admin-entry：公開頁的後台入口資料（ADR-0008）。
 *
 * 公開頁 HTML 由所有訪客共用，身分只能由瀏覽器另行取得；回應一律不可快取。
 * 沒有 `admin:access` 時回 `adminUser: null`，不透露登入狀態與其他權限。
 */
export async function GET() {
  try {
    const session = await getSession();
    const user = session?.user;
    const adminUser =
      user?.email && sessionHasPermission(session, "admin:access")
        ? { email: user.email, roleName: user.roleName ?? user.roleKey ?? "" }
        : null;
    return privateNoStore(jsonOk({ adminUser }));
  } catch (error: unknown) {
    return privateNoStore(handleApiError(error));
  }
}
