import { jsonOk, jsonError, handleApiError } from "@/lib/api-utils";
import { requireAdminMutation } from "@/lib/server/admin-mutation";
import { readJsonObject } from "@/lib/server/read-json";
import { postApiSchema, parsePostApiInput } from "@/lib/validations/post.schema";
import { postsQueries } from "@/lib/server-queries";
import { isVisibleCategory, postsUseCases } from "@/modules/posts";
import { revalidatePublicContent } from "@/lib/server/public-cache";

export async function GET() {
  const posts = await postsQueries.listPublishedPosts();
  return jsonOk(posts.map((post) => {
    const result: Partial<typeof post> & { authorId?: string } = { ...post };
    delete result.author;
    delete result.authorId;
    return { ...result, categories: post.categories.filter(isVisibleCategory) };
  }));
}

export async function POST(request: Request) {
  const authError = await requireAdminMutation(request, "posts:write");
  if (authError) return authError;

  try {
    const raw = await readJsonObject(request);
    const parsed = postApiSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? "輸入驗證失敗");
    }
    const input = parsePostApiInput(parsed.data);
    const post = await postsUseCases.createPost(input);
    // createPost 只回傳 id；未指定狀態時建立的是草稿
    if ((input.status ?? "DRAFT") !== "DRAFT") revalidatePublicContent("post.created");
    return jsonOk(post, { status: 201 });
  } catch (error: unknown) {
    return handleApiError(error);
  }
}

