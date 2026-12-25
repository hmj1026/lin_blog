import { handleApiError, jsonOk, jsonError } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { toSlugConflict } from "@/lib/server/write-errors";
import { readJsonObject } from "@/lib/server/read-json";
import { tagSchema } from "@/lib/validations/tag.schema";
import { postsQueries } from "@/lib/server-queries";
import { postsUseCases } from "@/modules/posts";
import { revalidatePublicContent } from "@/lib/server/public-cache";

export async function GET() {
  const tags = await postsQueries.listActiveTags();
  return jsonOk(tags);
}

export async function POST(request: Request) {
  const authError = await requireAdminMutation(request, "tags:manage");
  if (authError) return authError;

  try {
    const raw = await readJsonObject(request);
    const parsed = tagSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "輸入驗證失敗");
    }
    const tag = await postsUseCases.createTag(parsed.data).catch(async (error) => {
      throw await toSlugConflict(error, "標籤", parsed.data.slug, postsUseCases.listAllTags);
    });
    revalidatePublicContent("tag.created");
    return jsonOk(tag, { status: 201 });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

