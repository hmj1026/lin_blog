import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk, jsonError } from "@/lib/api-utils";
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
  return guardedRoute(request, "categories:manage", "admin.categories.create_failed", async () => {
    const raw = await readJsonObject(request);
    const parsed = categorySchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "輸入驗證失敗");
    }
    const category = await postsUseCases.createCategory(parsed.data);
    revalidatePublicContent("category.created");
    return jsonOk(category, { status: 201 });
  });
}

