import { jsonOk } from "@/lib/api-utils";
import { badRequest } from "@/lib/errors";
import { guardedRoute } from "@/lib/server/inquiry-admin";
import { auditInquiryType } from "@/lib/server/inquiry-type-changes";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { readJsonObject } from "@/lib/server/read-json";
import { inquiryTypes } from "@/modules/inquiries";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const PERMISSION = ["settings:manage"];

export async function PUT(request: Request, context: Context) {
  return guardedRoute(request, PERMISSION, "admin.inquiry_types.update_failed", async () => {
    const { id } = await context.params;
    const updated = await inquiryTypes.update(id, await readJsonObject(request));
    revalidatePublicContent("inquiry_type.updated");
    await auditInquiryType("inquiry_type.updated", id);
    return jsonOk(updated);
  });
}

export async function DELETE(request: Request, context: Context) {
  return guardedRoute(request, PERMISSION, "admin.inquiry_types.delete_failed", async () => {
    const { id } = await context.params;
    await inquiryTypes.remove(id);
    revalidatePublicContent("inquiry_type.deleted");
    await auditInquiryType("inquiry_type.deleted", id);
    return jsonOk({ id });
  });
}

/** `{ restore: true }` 還原已刪除的類型。 */
export async function PATCH(request: Request, context: Context) {
  return guardedRoute(request, PERMISSION, "admin.inquiry_types.restore_failed", async () => {
    const { id } = await context.params;
    if ((await readJsonObject(request)).restore !== true) throw badRequest("不支援的操作");
    await inquiryTypes.restore(id);
    revalidatePublicContent("inquiry_type.restored");
    await auditInquiryType("inquiry_type.restored", id);
    return jsonOk({ id });
  });
}
