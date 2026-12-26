import type { z } from "zod";
import { ApiException, badRequest, notFoundError } from "@/lib/errors";
import { categorySchema } from "@/lib/validations/category.schema";
import { tagSchema } from "@/lib/validations/tag.schema";
import type { RevisionContext } from "@/modules/revisions";
import type { CategoryRepository, SaveTaxonomyResult, TagRepository } from "./ports";

type Label = "分類" | "標籤";

function requireRecord<T>(label: Label, record: T | null): T {
  if (!record) throw notFoundError(`${label}不存在`);
  return record;
}

/** 讓還原流程能辨識代稱重複，不必比對訊息或把所有衝突都視為代稱問題。 */
export class DuplicateTaxonomySlug extends ApiException {
  constructor(label: Label, name?: string) {
    super(name === undefined
      ? "代稱已被使用"
      : `代稱已被使用：垃圾桶中的${label}「${name}」占用此代稱，請到垃圾桶復原並改掉它的代稱，或改用其他代稱`, 409);
  }
}

function saved<T>(label: Label, result: SaveTaxonomyResult<T>): T {
  if (result.status === "missing") throw notFoundError(`${label}不存在`);
  if (result.status === "duplicate") throw new DuplicateTaxonomySlug(label, result.deletedOccupantName);
  return result.record;
}

async function merge(
  label: Label, repository: CategoryRepository | TagRepository,
  sourceId: string, targetId: string, actorId: string | null,
) {
  if (sourceId === targetId) throw badRequest(`${label}不能合併到自身`);
  return repository.merge(sourceId, targetId, actorId);
}

export function createTaxonomyUseCases({ categories, tags }: { categories: CategoryRepository; tags: TagRepository }) {
  return {
    countActiveCategories: () => categories.countActive(),
    listActiveCategories: (params?: Parameters<CategoryRepository["listActive"]>[0]) => categories.listActive(params),
    listAllCategories: () => categories.listAll(),
    getCategoryBySlug: (slug: string) => categories.getBySlug(slug),
    createCategory: async (payload: z.infer<typeof categorySchema>) =>
      saved("分類", await categories.create(categorySchema.parse(payload))),
    updateCategory: async (id: string, payload: z.infer<typeof categorySchema>, revision: RevisionContext = { actorId: null }) =>
      saved("分類", await categories.update(id, categorySchema.parse(payload), revision)),
    getCategoryDeletionImpact: async (id: string) => ({
      affectedPosts: await categories.countPostsByCategory(id),
    }),
    removeCategory: async (id: string) => {
      const affectedPosts = await categories.countPostsByCategory(id);
      const removed = requireRecord("分類", await categories.softDelete(id));
      return { ...removed, affectedPosts };
    },
    restoreCategory: async (id: string) => requireRecord("分類", await categories.restore(id)),
    mergeCategory: (sourceId: string, targetId: string, actorId: string | null = null) =>
      merge("分類", categories, sourceId, targetId, actorId),
    undoCategoryMerge: (sourceId: string) => categories.undoMerge(sourceId),

    countActiveTags: () => tags.countActive(),
    listActiveTags: (params?: Parameters<TagRepository["listActive"]>[0]) => tags.listActive(params),
    listAllTags: () => tags.listAll(),
    findTagsBySlugOrName: (value: string) => tags.findBySlugOrName(value),
    createTag: async (payload: z.infer<typeof tagSchema>) =>
      saved("標籤", await tags.create(tagSchema.parse(payload))),
    updateTag: async (id: string, payload: z.infer<typeof tagSchema>, revision: RevisionContext = { actorId: null }) =>
      saved("標籤", await tags.update(id, tagSchema.parse(payload), revision)),
    removeTag: async (id: string) => requireRecord("標籤", await tags.softDelete(id)),
    restoreTag: async (id: string) => requireRecord("標籤", await tags.restore(id)),
    mergeTag: (sourceId: string, targetId: string, actorId: string | null = null) =>
      merge("標籤", tags, sourceId, targetId, actorId),
    undoTagMerge: (sourceId: string) => tags.undoMerge(sourceId),
  };
}
