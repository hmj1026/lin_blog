import "server-only";
import { requirePermission } from "@/lib/api-utils";
import { privateNoStore } from "./private-no-store";
import { requireSameOrigin } from "./same-origin";

/** 管理 mutation 的共用前置檢查：權限 → 同源；拒絕回應一律禁止快取，通過時回傳 null。 */
export async function requireAdminMutation(request: Request, permission: string): Promise<Response | null> {
  const rejected = await requirePermission(permission) ?? requireSameOrigin(request);
  return rejected ? privateNoStore(rejected) : null;
}
