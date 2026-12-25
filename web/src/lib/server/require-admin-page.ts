import "server-only";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { sessionHasPermission } from "@/lib/rbac";

/** 後台頁面守門：未登入導向登入頁；回傳權限快照，缺少任一必要權限時回傳 null。 */
export async function requireAdminPage(permission: string): Promise<string[] | null> {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login");
  if (!session.user.roleId) return null;
  if (!sessionHasPermission(session, "admin:access") || !sessionHasPermission(session, permission)) return null;
  return session.user.permissions ?? [];
}
