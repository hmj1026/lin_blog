import { jsonOk } from "@/lib/api-utils";
import { getClientIp } from "@/lib/client-ip";
import { analyticsUseCases } from "@/modules/analytics";
import { postsQueries } from "@/lib/server-queries";

// 公開快取不受影響：瀏覽數不直接顯示；熱門文章隨頁面定期更新即可

export const dynamic = "force-dynamic";

const VISIT_MAX_LENGTH = 2000;

type Body = { slug?: string; source?: "frontend" | "preview"; referrer?: unknown; search?: unknown };

/** 請求本身的 Referer 是文章自己的網址，只能採用前台送出的上一頁。 */
function parseVisit({ referrer, search }: Body) {
  if (typeof referrer !== "string" || typeof search !== "string") return undefined;
  return { referrer: referrer.slice(0, VISIT_MAX_LENGTH), search: search.slice(0, VISIT_MAX_LENGTH) };
}

export async function POST(request: Request) {
  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    // ignore
  }

  const slug = body.slug?.trim();
  if (!slug) return jsonOk({ ignored: true });
  if (body.source === "preview") return jsonOk({ ignored: true });

  const post = await postsQueries.getPostBySlug(slug);
  if (!post || post.deletedAt || post.status !== "PUBLISHED") return jsonOk({ ignored: true });

  const ip = getClientIp(request.headers);
  const ua = request.headers.get("user-agent") ?? "";
  const acceptLanguage = request.headers.get("accept-language") ?? undefined;

  const result = await analyticsUseCases.recordPostView({
    post: { id: post.id, slug: post.slug, deletedAt: post.deletedAt, status: post.status },
    source: body.source,
    ip,
    userAgent: ua,
    visit: parseVisit(body),
    acceptLanguage,
  });

  if ("ignored" in result) return jsonOk({ ignored: true });
  return jsonOk({ ok: true });
}
