import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { publicPostWhere } from "@/lib/prisma/public-post-visibility";
import { readShowCases } from "@/lib/prisma/case-visibility";
import { invalidateSlugRedirects } from "@/lib/slug-redirect-cache";
import type { MergeSnapshot } from "@/modules/revisions/record";
import { mapPostTypeFromPrisma } from "./mappers";
import type { SlugRedirectSources, SlugResource } from "../../domain/slug-redirects";

type Tx = Prisma.TransactionClient;

/** 可能異動代稱紀錄的交易；提交後讓轉址對照表失效。 */
export async function changingSlugs<T>(work: (tx: Tx) => Promise<T>, options?: { timeout: number }): Promise<T> {
  const result = await prisma.$transaction(work, options);
  invalidateSlugRedirects();
  return result;
}

/** 代稱被使用中的項目取用後，不再是任何項目的舊代稱。 */
export async function claimSlug(tx: Tx, resourceType: SlugResource, slug: string) {
  await tx.slugHistory.deleteMany({ where: { resourceType, slug } });
}

/** `createdAt` 由應用程式填寫，才能與合併紀錄的時間比較。 */
function remember(tx: Tx, resourceType: SlugResource, slug: string, resourceId: string) {
  const data = { resourceId, createdAt: new Date() };
  return tx.slugHistory.upsert({
    where: { resourceType_slug: { resourceType, slug } },
    create: { resourceType, slug, ...data },
    update: data,
  });
}

/** 與代稱變更在同一交易內呼叫；代稱沒有改變時不做事。 */
export async function recordSlugChange(tx: Tx, resourceType: SlugResource, resourceId: string, before: string | undefined, after: string) {
  if (before === after) return;
  await claimSlug(tx, resourceType, after);
  if (before) await remember(tx, resourceType, before, resourceId);
}

/** 合併時把來源的代稱與舊代稱轉給目標；回傳原有的舊代稱供撤銷。 */
export async function redirectMergedSlugs(tx: Tx, resourceType: SlugResource, source: { id: string; slug: string }, targetId: string): Promise<string[]> {
  const rows = await tx.slugHistory.findMany({ where: { resourceType, resourceId: source.id }, select: { slug: true } });
  await tx.slugHistory.updateMany({ where: { resourceType, resourceId: source.id }, data: { resourceId: targetId } });
  await remember(tx, resourceType, source.slug, targetId);
  return rows.map(({ slug }) => slug);
}

/**
 * 來源復原時（撤銷合併或只復原項目）取回它合併前的舊代稱。
 * 只搬合併當時就存在的紀錄：目標之後自己改名可能留下相同的舊代稱。
 */
export async function restoreMergedSlugs(tx: Tx, resourceType: SlugResource, source: { id: string; slug: string }, merge?: MergeSnapshot) {
  if (merge) {
    await tx.slugHistory.updateMany({
      where: { resourceType, resourceId: merge.targetId, slug: { in: merge.slugs ?? [] }, createdAt: { lte: new Date(merge.deletedAt) } },
      data: { resourceId: source.id },
    });
  }
  await claimSlug(tx, resourceType, source.slug);
}

/** 讀取轉址對照表所需的資料。 */
export async function loadSlugRedirectSources(): Promise<SlugRedirectSources> {
  const history = await prisma.slugHistory.findMany({ select: { resourceType: true, slug: true, resourceId: true } });
  const postHistory = history.filter((row) => row.resourceType === "POST");
  const live = { where: { deletedAt: null }, select: { id: true, slug: true, name: true } };
  // 案例頁關閉時，案例的舊代稱不轉址
  const types = (await readShowCases()) ? "ALL" : "ARTICLE";
  const [posts, livePosts, categories, tags] = await Promise.all([
    prisma.post.findMany({
      where: { ...publicPostWhere(new Date(), types), id: { in: postHistory.map((row) => row.resourceId) } },
      select: { id: true, slug: true, type: true },
    }),
    prisma.post.findMany({ where: { deletedAt: null, slug: { in: postHistory.map((row) => row.slug) } }, select: { slug: true } }),
    prisma.category.findMany({ ...live, select: { ...live.select, purpose: true } }),
    prisma.tag.findMany(live),
  ]);
  return {
    history,
    posts: posts.map((post) => ({ ...post, type: mapPostTypeFromPrisma(post.type) })),
    categories,
    tags,
    livePostSlugs: livePosts.map(({ slug }) => slug),
  };
}
