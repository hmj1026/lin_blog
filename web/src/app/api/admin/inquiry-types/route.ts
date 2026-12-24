import { jsonOk } from "@/lib/api-utils";
import { guardedRoute } from "@/lib/server/inquiry-admin";
import { readJsonObject } from "@/lib/server/read-json";
import { inquiryTypeChanged } from "@/lib/server/inquiry-type-changes";
import { inquiryTypes } from "@/modules/inquiries";

export const dynamic = "force-dynamic";

const PERMISSION = ["settings:manage"];

export async function GET() {
  return guardedRoute(PERMISSION, "admin.inquiry_types.list_failed", async () => jsonOk(await inquiryTypes.list()));
}

export async function POST(request: Request) {
  return guardedRoute(PERMISSION, "admin.inquiry_types.create_failed", async () => {
    const created = await inquiryTypes.create(await readJsonObject(request));
    await inquiryTypeChanged("inquiry_type.created", created.id);
    return jsonOk(created, { status: 201 });
  });
}

/** 依 `ids` 重新排序。 */
export async function PUT(request: Request) {
  return guardedRoute(PERMISSION, "admin.inquiry_types.reorder_failed", async () => {
    await inquiryTypes.reorder((await readJsonObject(request)).ids);
    await inquiryTypeChanged("inquiry_type.reordered", "all");
    return jsonOk({ reordered: true });
  });
}
