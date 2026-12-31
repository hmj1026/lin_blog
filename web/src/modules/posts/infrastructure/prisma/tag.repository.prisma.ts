import type { TagRepository } from "../../application/ports";
import { prisma } from "@/lib/db";
import { notFoundError } from "@/lib/errors";
import { publicPostWhere } from "@/lib/prisma/public-post-visibility";
import { purposeWhere } from "./post.repository.prisma";
import { findUndoableMerges, lockRevisions, recordMerge, withRevision } from "@/modules/revisions/record";
import { MERGE_TRANSACTION, assertMergeUndoable, listMergeTargets, lockItems, lockPosts, markPostsChanged, planUndo } from "./taxonomy-merge";
import { nullIfMissing, saveTaxonomy } from "./taxonomy-write";
import { changingSlugs, claimSlug, recordSlugChange, redirectMergedSlugs, restoreMergedSlugs } from "./slug-history";

export const tagRepositoryPrisma: TagRepository = {
  async listActive(params) {
    const professional = { some: { ...publicPostWhere(new Date()), AND: [purposeWhere("PROFESSIONAL")] } };
    return prisma.tag.findMany({
      where: { deletedAt: null, posts: params?.professionalOnly ? professional : undefined },
      orderBy: { name: "asc" },
    });
  },
  async listAll() {
    const tags = await prisma.tag.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { posts: { where: { deletedAt: null } } } } },
    });
    const mergeTargets = await listMergeTargets("tag", tags);
    return tags.map(({ _count, ...tag }) => ({ ...tag, postCount: _count.posts, mergedInto: mergeTargets.get(tag.id) }));
  },
  async findBySlugOrName(value) {
    return prisma.tag.findMany({ where: { deletedAt: null, OR: [{ slug: value }, { name: value }] } });
  },
  create(data) {
    return saveTaxonomy("tag", data.slug, async (tx) => {
      const created = await tx.tag.create({ data });
      await claimSlug(tx, "TAG", created.slug);
      return created;
    });
  },
  update(id, data, revision) {
    return saveTaxonomy("tag", data.slug, (tx) => withRevision(tx, { resource: "tag", id, ...revision }, () => (
      // 含已刪除：withRevision 快照前讀取，同交易內隨即驗證 deletedAt
      tx.tag.findUnique({ where: { id }, select: { slug: true, name: true } })
    ), async () => {
      const before = await tx.tag.findUnique({ where: { id }, select: { slug: true, deletedAt: true } });
      // 已刪除（含已合併）的項目改名會改寫轉址
      if (!before) return null;
      if (before.deletedAt) throw notFoundError("標籤不存在或已刪除");
      const updated = await tx.tag.update({ where: { id, deletedAt: null }, data });
      await recordSlugChange(tx, "TAG", id, before.slug, updated.slug);
      return updated;
    }));
  },
  softDelete(id) {
    // 重複刪除會改寫刪除時間，使合併紀錄對不上而無法撤銷或找到合併目標
    return nullIfMissing(() => prisma.tag.update({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } }));
  },
  restore(id) {
    return nullIfMissing(() => changingSlugs(async (tx) => {
      await lockRevisions(tx, { resource: "tag", id });
      const source = await tx.tag.findUnique({ where: { id }, select: { id: true, deletedAt: true } });
      // 因合併而刪除時，取回合併前的舊代稱
      const merge = source ? (await findUndoableMerges(tx, "tag", [source])).get(id) : undefined;
      const restored = await tx.tag.update({ where: { id }, data: { deletedAt: null } });
      await restoreMergedSlugs(tx, "TAG", restored, merge);
      return restored;
    }));
  },
  async merge(sourceId, targetId, actorId) {
    return changingSlugs(async (tx) => {
      await lockRevisions(tx, { resource: "tag", id: sourceId });
      await lockItems(tx, "tag", [sourceId, targetId]);
      // 含已刪除：合併標籤時連同垃圾桶文章一併搬移，避免復原後指向已合併標籤
      const attached = await tx.post.findMany({ where: { tags: { some: { id: sourceId } } }, select: { id: true } });
      await lockPosts(tx, attached.map(({ id }) => id));
      const [source, target] = await Promise.all([
        tx.tag.findUnique({
          where: { id: sourceId },
          select: { slug: true, deletedAt: true, posts: { select: { id: true, deletedAt: true, tags: { select: { id: true } } } } },
        }),
        tx.tag.findUnique({ where: { id: targetId }, select: { deletedAt: true } }),
      ]);
      if (!source || source.deletedAt) throw notFoundError("來源標籤不存在或已刪除");
      if (!target || target.deletedAt) throw notFoundError("目標標籤不存在或已刪除");
      // 一次批次連結至目標、自來源移除並軟刪除來源，避免逐篇 update 造成 N+1 與交易逾時。
      const postIds = source.posts.map((post) => ({ id: post.id }));
      if (postIds.length > 0) {
        await tx.tag.update({ where: { id: targetId }, data: { posts: { connect: postIds } } });
      }
      const deletedAt = new Date();
      await tx.tag.update({
        where: { id: sourceId },
        data: { deletedAt, ...(postIds.length > 0 ? { posts: { disconnect: postIds } } : {}) },
      });
      const slugs = await redirectMergedSlugs(tx, "TAG", { id: sourceId, slug: source.slug }, targetId);
      await recordMerge(tx, "tag", sourceId, {
        targetId, deletedAt: deletedAt.toISOString(), slugs,
        posts: source.posts.map((post) => ({ id: post.id, before: post.tags.map(({ id }) => id) })),
      }, actorId);
      // movedPosts 僅計「未刪除且尚未連結目標」的來源文章：垃圾桶文章與重複關聯不得灌水目標計數。
      const movedPosts = source.posts.filter((post) => !post.deletedAt && !post.tags.some(({ id }) => id === targetId)).length;
      return { id: sourceId, movedPosts };
    }, MERGE_TRANSACTION);
  },
  async undoMerge(sourceId) {
    return changingSlugs(async (tx) => {
      await lockRevisions(tx, { resource: "tag", id: sourceId });
      const source = await tx.tag.findUnique({ where: { id: sourceId }, select: { id: true, slug: true, deletedAt: true } });
      const merge = await assertMergeUndoable(tx, "tag", source);
      const plan = await planUndo(tx, "tag", sourceId, merge);
      await tx.tag.update({
        where: { id: sourceId },
        data: { deletedAt: null, posts: { connect: plan.moveBack.map((id) => ({ id })) } },
      });
      await tx.tag.update({ where: { id: merge.targetId }, data: { posts: { disconnect: plan.leaveTarget.map((id) => ({ id })) } } });
      await markPostsChanged(tx, plan.moveBack);
      await restoreMergedSlugs(tx, "TAG", source!, merge);
      return { id: sourceId, movedPosts: plan.movedPosts, skippedPosts: plan.skippedPosts };
    }, MERGE_TRANSACTION);
  },
};
