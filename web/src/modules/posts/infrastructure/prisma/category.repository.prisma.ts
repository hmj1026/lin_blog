import type { CategoryRepository } from "../../application/ports";
import { prisma } from "@/lib/db";
import { publicPostWhere } from "@/lib/prisma/public-post-visibility";
import { purposeWhere } from "./post.repository.prisma";
import { notFoundError } from "@/lib/errors";
import { findUndoableMerges, lockRevisions, recordMerge, withRevision } from "@/modules/revisions/record";
import { MERGE_TRANSACTION, assertMergeUndoable, listMergeTargets, lockItems, lockPosts, markPostsChanged, planUndo } from "./taxonomy-merge";
import { nullIfMissing, saveTaxonomy } from "./taxonomy-write";
import { changingSlugs, claimSlug, recordSlugChange, redirectMergedSlugs, restoreMergedSlugs } from "./slug-history";

export const categoryRepositoryPrisma: CategoryRepository = {
  async listActive(params) {
    return prisma.category.findMany({
      where: {
        deletedAt: null,
        showInNav: params?.showInNav ?? undefined,
        purpose: params?.purpose ?? (params?.visibleOnly ? { not: "HIDDEN" } : undefined),
        // 與分類頁相同的範圍：公開文章，並依用途劃分專業與生活
        posts: params?.withPublicPosts
          ? { some: { AND: [publicPostWhere(new Date()), purposeWhere(params.purpose)] } }
          : undefined,
      },
      orderBy: [{ navOrder: "asc" }, { name: "asc" }],
    });
  },
  async listAll() {
    const categories = await prisma.category.findMany({
      orderBy: [{ navOrder: "asc" }, { name: "asc" }],
      include: { _count: { select: { posts: { where: { deletedAt: null } } } } },
    });
    const mergeTargets = await listMergeTargets("category", categories);
    return categories.map(({ _count, ...category }) => ({ ...category, postCount: _count.posts, mergedInto: mergeTargets.get(category.id) }));
  },
  async getBySlug(slug) {
    const category = await prisma.category.findUnique({ where: { slug } });
    if (!category || category.deletedAt) return null;
    return category;
  },
  create(data) {
    return saveTaxonomy("category", data.slug, async (tx) => {
      const created = await tx.category.create({ data: { ...data } });
      await claimSlug(tx, "CATEGORY", created.slug);
      return created;
    });
  },
  update(id, data, revision) {
    return saveTaxonomy("category", data.slug, (tx) => withRevision(tx, { resource: "category", id, ...revision }, () => (
      // 含已刪除：withRevision 快照前讀取，同交易內隨即驗證 deletedAt
      tx.category.findUnique({ where: { id }, select: { slug: true, name: true, showInNav: true, navOrder: true, purpose: true } })
    ), async () => {
      const before = await tx.category.findUnique({ where: { id }, select: { slug: true, deletedAt: true } });
      // 已刪除（含已合併）的項目改名會改寫轉址
      if (!before) return null;
      if (before.deletedAt) throw notFoundError("分類不存在或已刪除");
      const updated = await tx.category.update({ where: { id, deletedAt: null }, data });
      await recordSlugChange(tx, "CATEGORY", id, before.slug, updated.slug);
      return updated;
    }));
  },
  softDelete(id) {
    // 重複刪除會改寫刪除時間，使合併紀錄對不上而無法撤銷或找到合併目標
    return nullIfMissing(() => prisma.category.update({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } }));
  },
  restore(id) {
    return nullIfMissing(() => changingSlugs(async (tx) => {
      await lockRevisions(tx, { resource: "category", id });
      const source = await tx.category.findUnique({ where: { id }, select: { id: true, deletedAt: true } });
      // 因合併而刪除時，取回合併前的舊代稱
      const merge = source ? (await findUndoableMerges(tx, "category", [source])).get(id) : undefined;
      const restored = await tx.category.update({ where: { id }, data: { deletedAt: null } });
      await restoreMergedSlugs(tx, "CATEGORY", restored, merge);
      return restored;
    }));
  },
  countPostsByCategory: (categoryId) =>
    prisma.post.count({
      where: { deletedAt: null, categories: { some: { id: categoryId } } },
    }),
  async merge(sourceId, targetId, actorId) {
    return changingSlugs(async (tx) => {
      await lockRevisions(tx, { resource: "category", id: sourceId });
      await lockItems(tx, "category", [sourceId, targetId]);
      // 含已刪除：合併分類時連同垃圾桶文章一併搬移，避免復原後指向已合併分類
      const attached = await tx.post.findMany({ where: { categories: { some: { id: sourceId } } }, select: { id: true } });
      await lockPosts(tx, attached.map(({ id }) => id));
      const [source, target] = await Promise.all([
        tx.category.findUnique({
          where: { id: sourceId },
          select: { slug: true, deletedAt: true, showInNav: true, posts: { select: { id: true, deletedAt: true, categories: { select: { id: true } } } } },
        }),
        tx.category.findUnique({ where: { id: targetId }, select: { deletedAt: true } }),
      ]);
      if (!source || source.deletedAt) throw notFoundError("來源分類不存在或已刪除");
      if (!target || target.deletedAt) throw notFoundError("目標分類不存在或已刪除");
      // 一次批次連結至目標、自來源移除並軟刪除來源，避免逐篇 update 造成 N+1 與交易逾時。
      const postIds = source.posts.map((post) => ({ id: post.id }));
      if (postIds.length > 0) {
        await tx.category.update({ where: { id: targetId }, data: { posts: { connect: postIds } } });
      }
      const deletedAt = new Date();
      await tx.category.update({
        where: { id: sourceId },
        data: { deletedAt, showInNav: false, ...(postIds.length > 0 ? { posts: { disconnect: postIds } } : {}) },
      });
      const slugs = await redirectMergedSlugs(tx, "CATEGORY", { id: sourceId, slug: source.slug }, targetId);
      await recordMerge(tx, "category", sourceId, {
        targetId, deletedAt: deletedAt.toISOString(), showInNav: source.showInNav, slugs,
        posts: source.posts.map((post) => ({ id: post.id, before: post.categories.map(({ id }) => id) })),
      }, actorId);
      // movedPosts 僅計「未刪除且尚未連結目標」的來源文章：垃圾桶文章與重複關聯不得灌水目標的 active postCount。
      const movedPosts = source.posts.filter((post) => !post.deletedAt && !post.categories.some(({ id }) => id === targetId)).length;
      return { id: sourceId, movedPosts };
    }, MERGE_TRANSACTION);
  },
  async undoMerge(sourceId) {
    return changingSlugs(async (tx) => {
      await lockRevisions(tx, { resource: "category", id: sourceId });
      const source = await tx.category.findUnique({ where: { id: sourceId }, select: { id: true, slug: true, deletedAt: true } });
      const merge = await assertMergeUndoable(tx, "category", source);
      const plan = await planUndo(tx, "category", sourceId, merge);
      await tx.category.update({
        where: { id: sourceId },
        data: { deletedAt: null, showInNav: merge.showInNav, posts: { connect: plan.moveBack.map((id) => ({ id })) } },
      });
      await tx.category.update({ where: { id: merge.targetId }, data: { posts: { disconnect: plan.leaveTarget.map((id) => ({ id })) } } });
      await markPostsChanged(tx, plan.moveBack);
      await restoreMergedSlugs(tx, "CATEGORY", source!, merge);
      return { id: sourceId, movedPosts: plan.movedPosts, skippedPosts: plan.skippedPosts, showInNav: merge.showInNav };
    }, MERGE_TRANSACTION);
  },
};
