import "server-only";
import { ZodError } from "zod";
import { jsonError, requireAnyPermission, requirePermission } from "@/lib/api-utils";
import { ApiException } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { privateNoStore } from "@/lib/server/private-no-store";
import { requireSameOrigin } from "@/lib/server/same-origin";

export const EXPORT_PERMISSION = "exports:download";
export const INQUIRY_PERMISSION = "inquiries:manage";

/** 陣列須依序通過每一項，any 只需符合其中一項。 */
export type RoutePermissions = string | string[] | { any: string[] };

async function checkPermissions(permissions: RoutePermissions) {
  if (typeof permissions === "string") return requirePermission(permissions);
  if (!Array.isArray(permissions)) return requireAnyPermission(permissions.any);
  if (!permissions.length) return jsonError("禁止存取", 403);
  for (const permission of permissions) {
    const denied = await requirePermission(permission);
    if (denied) return denied;
  }
  return null;
}

/** 保留特定端點的錯誤文案與回應標頭，未指定的錯誤仍由共用流程處理。 */
type RouteErrors = {
  map: (error: unknown) => Response | undefined;
  unexpectedMessage?: string;
};

function failure(error: unknown, event: string, errors?: RouteErrors) {
  const mapped = errors?.map(error);
  if (mapped) return mapped;
  if (error instanceof ApiException) return jsonError(error.message, error.status, undefined, error.code);
  if (error instanceof ZodError) return jsonError(error.issues[0]?.message ?? "輸入驗證失敗", 400);
  // 例外訊息與堆疊可能包含個資或完整寫入內容，只記錄錯誤類別。
  logger.error(event, { code: error instanceof Error ? error.name : "UNKNOWN" });
  return jsonError(errors?.unexpectedMessage ?? "系統發生錯誤，請稍後再試", 500);
}

/** 先檢查權限，非 GET 請求另驗同源。所有回應一律禁止快取。 */
export async function guardedRoute(
  request: Request,
  permissions: RoutePermissions,
  event: string,
  handle: () => Promise<Response>,
  errors?: RouteErrors,
): Promise<Response> {
  try {
    const denied = await checkPermissions(permissions);
    if (denied) return privateNoStore(denied);
    if (request.method !== "GET") {
      const foreign = requireSameOrigin(request);
      if (foreign) return privateNoStore(foreign);
    }
    return privateNoStore(await handle());
  } catch (error) {
    return privateNoStore(failure(error, event, errors));
  }
}
