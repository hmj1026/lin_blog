import { jsonOk } from "@/lib/api-utils";
import { badRequest } from "@/lib/errors";
import { guardedRoute } from "@/lib/server/inquiry-admin";
import { inquiryTypeChanged } from "@/lib/server/inquiry-type-changes";
import { readJsonObject } from "@/lib/server/read-json";
import { inquiryTypes } from "@/modules/inquiries";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const PERMISSION = ["settings:manage"];

export async function PUT(request: Request, context: Context) {
  return guardedRoute(PERMISSION, "admin.inquiry_types.update_failed", async () => {
    const { id } = await context.params;
    const updated = await inquiryTypes.update(id, await readJsonObject(request));
    await inquiryTypeChanged("inquiry_type.updated", id);
    return jsonOk(updated);
  });
}

export async function DELETE(_request: Request, context: Context) {
  return guardedRoute(PERMISSION, "admin.inquiry_types.delete_failed", async () => {
    const { id } = await context.params;
    await inquiryTypes.remove(id);
    await inquiryTypeChanged("inquiry_type.deleted", id);
    return jsonOk({ id });
  });
}

/** `{ restore: true }` 還原已刪除的類型。 */
export async function PATCH(request: Request, context: Context) {
  return guardedRoute(PERMISSION, "admin.inquiry_types.restore_failed", async () => {
    const { id } = await context.params;
    if ((await readJsonObject(request)).restore !== true) throw badRequest("不支援的操作");
    await inquiryTypes.restore(id);
    await inquiryTypeChanged("inquiry_type.restored", id);
    return jsonOk({ id });
  });
}
