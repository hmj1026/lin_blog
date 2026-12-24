import { jsonOk } from "@/lib/api-utils";
import { recordAuditEventSafely } from "@/lib/server/audit-safe";
import { guardedRoute } from "@/lib/server/guarded-route";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { readJsonObject } from "@/lib/server/read-json";
import { industriesUseCases } from "@/modules/posts";

export const dynamic = "force-dynamic";

const PERMISSION = ["settings:manage"];

export async function GET(request: Request) {
  return guardedRoute(request, PERMISSION, "admin.industries.list_failed", async () => jsonOk(await industriesUseCases.list()));
}

export async function POST(request: Request) {
  return guardedRoute(request, PERMISSION, "admin.industries.create_failed", async () => {
    const created = await industriesUseCases.create(await readJsonObject(request));
    revalidatePublicContent("industry.created");
    await recordAuditEventSafely({ action: "industry.created", resourceType: "industry", resourceId: created.id });
    return jsonOk(created, { status: 201 });
  });
}

/** 依 `ids` 重新排序。 */
export async function PUT(request: Request) {
  return guardedRoute(request, PERMISSION, "admin.industries.reorder_failed", async () => {
    await industriesUseCases.reorder((await readJsonObject(request)).ids);
    revalidatePublicContent("industry.reordered");
    await recordAuditEventSafely({ action: "industry.reordered", resourceType: "industry", resourceId: "all" });
    return jsonOk({ reordered: true });
  });
}
