import { handleApiError, jsonOk, jsonError } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { readJsonObject } from "@/lib/server/read-json";
import { categorySchema } from "@/lib/validations/category.schema";
import { postsQueries } from "@/lib/server-queries";
import { postsUseCases } from "@/modules/posts";
import { revalidatePublicContent } from "@/lib/server/public-cache";

export async function GET() {
  const categories = await postsQueries.listActiveCategories({ visibleOnly: true });
  return jsonOk(categories);
}

export async function POST(request: Request) {
  const authError = await requireAdminMutation(request, "categories:manage");
  if (authError) return authError;

  try {
    const raw = await readJsonObject(request);
    const parsed = categorySchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "輸入驗證失敗");
    }
    const category = await postsUseCases.createCategory(parsed.data);
    revalidatePublicContent("category.created");
    return jsonOk(category, { status: 201 });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

