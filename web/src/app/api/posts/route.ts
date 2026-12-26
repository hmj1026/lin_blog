import { guardedRoute } from "@/lib/server/guarded-route";
import { jsonOk, jsonError } from "@/lib/api-utils";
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
  return guardedRoute(request, "posts:write", "admin.posts.create_failed", async () => {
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
  });
}

