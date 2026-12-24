import "server-only";
import { requireAnyPermission, requirePermission } from "@/lib/api-utils";
import { privateNoStore } from "./private-no-store";
import { requireSameOrigin } from "./same-origin";

/**
 * 管理 mutation 的共用前置檢查：權限 → 同源；拒絕回應一律禁止快取，通過時回傳 null。
 * 傳入多個權限代表具有任一項即可。
 */
export async function requireAdminMutation(request: Request, permission: string | string[]): Promise<Response | null> {
  const denied = Array.isArray(permission) ? requireAnyPermission(permission) : requirePermission(permission);
  const rejected = await denied ?? requireSameOrigin(request);
  return rejected ? privateNoStore(rejected) : null;
}
