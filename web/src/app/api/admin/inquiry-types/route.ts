import { jsonOk } from "@/lib/api-utils";
import { guardedRoute } from "@/lib/server/inquiry-admin";
import { auditInquiryType } from "@/lib/server/inquiry-type-changes";
import { revalidatePublicContent } from "@/lib/server/public-cache";
import { readJsonObject } from "@/lib/server/read-json";
import { inquiryTypes } from "@/modules/inquiries";

export const dynamic = "force-dynamic";

const PERMISSION = ["settings:manage"];

export async function GET(request: Request) {
  return guardedRoute(request, PERMISSION, "admin.inquiry_types.list_failed", async () => jsonOk(await inquiryTypes.list()));
}

export async function POST(request: Request) {
  return guardedRoute(request, PERMISSION, "admin.inquiry_types.create_failed", async () => {
    const created = await inquiryTypes.create(await readJsonObject(request));
    revalidatePublicContent("inquiry_type.created");
    await auditInquiryType("inquiry_type.created", created.id);
    return jsonOk(created, { status: 201 });
  });
}

/** 依 `ids` 重新排序。 */
export async function PUT(request: Request) {
  return guardedRoute(request, PERMISSION, "admin.inquiry_types.reorder_failed", async () => {
    await inquiryTypes.reorder((await readJsonObject(request)).ids);
    revalidatePublicContent("inquiry_type.reordered");
    await auditInquiryType("inquiry_type.reordered", "all");
    return jsonOk({ reordered: true });
  });
}
