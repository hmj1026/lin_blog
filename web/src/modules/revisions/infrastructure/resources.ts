import { conflict } from "@/lib/errors";
import { uniqueConflictFields } from "@/lib/prisma-errors";
import { NEWSLETTER_SECTION_FIELDS } from "@/modules/newsletter/client";
import { PAGE_DRAFT_PERMISSIONS, pageDraftUseCases, type DraftPage } from "@/modules/page-drafts";
import { DuplicateTaxonomySlug, industriesUseCases, isReadablePost, postsUseCases } from "@/modules/posts";
import { DuplicateRoleKey, securityAdminUseCases } from "@/modules/security-admin";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { HOME_SECTION_LABELS, NAV_ITEM_PATHS, publicPageSwitches } from "@/modules/site-appearance/client";
import { sitePagesUseCases } from "@/modules/site-pages";
import { siteSettingsUseCases } from "@/modules/site-settings";
import type { ResourceAdapter, RevisionDependencies } from "../application/ports";
import type { RevisionResource, Snapshot } from "../domain/revision";
import { REVISION_FIELD_LABELS } from "../domain/revision-labels";

function draftPage(page: DraftPage): ResourceAdapter["update"] {
  return (_id, data, by, { replaceDraft = false, draftRevision = 0 }) =>
    pageDraftUseCases.restore(page, data, { revision: draftRevision, replace: replaceDraft, editorId: by.actorId });
}

const adapters: Record<RevisionResource, ResourceAdapter> = {
  homepage: {
    // 舊草稿沒有頁面開關，與發布流程一樣沿用公開值。
    current: async () => ({
      ...publicPageSwitches(await siteSettingsUseCases.getDefault()),
      ...((await pageDraftUseCases.get("homepage"))?.content ?? await siteAppearanceUseCases.getHomepage()),
    }),
    upgrade: (snapshot) => siteAppearanceUseCases.upgradeHomepage(snapshot),
    update: draftPage("homepage"),
    async names(ids, canReadUnpublishedPosts) {
      const [categories, posts] = await Promise.all([
        postsUseCases.listActiveCategories(), postsUseCases.listActiveFeaturedPostMetadata(ids),
      ]);
      const names = new Map(categories.map(({ id, name }) => [id, name]));
      for (const post of posts) {
        const readable = post.type === "ARTICLE" && isReadablePost(post, { allowDraft: false });
        names.set(post.id, canReadUnpublishedPosts || readable ? post.title : "未公開的文章");
      }
      return names;
    },
  },
  "site-settings": {
    current: () => siteSettingsUseCases.getOrCreateDefault(),
    update: (_id, data, by) => siteSettingsUseCases.updateDefault(data, by),
  },
  about: {
    // 舊草稿缺少後來新增的欄位，與發布流程一樣沿用公開值。
    current: async () => ({
      ...await siteSettingsUseCases.getOrCreateDefault(), ...(await pageDraftUseCases.get("about"))?.content,
    }),
    update: draftPage("about"),
  },
  collaboration: {
    current: () => sitePagesUseCases.getCollaboration(),
    update: (_id, data, by) => sitePagesUseCases.updateCollaboration(data, by),
  },
  category: {
    current: async (id) => (await postsUseCases.listActiveCategories()).find((item) => item.id === id),
    update: (id, data, by) => postsUseCases.updateCategory(id, data as Parameters<typeof postsUseCases.updateCategory>[1], by),
  },
  tag: {
    current: async (id) => (await postsUseCases.listActiveTags()).find((item) => item.id === id),
    update: (id, data, by) => postsUseCases.updateTag(id, data as Parameters<typeof postsUseCases.updateTag>[1], by),
  },
  industry: {
    current: async (id) => (await industriesUseCases.list()).find((item) => item.id === id && !item.deletedAt),
    update: (id, data, by) => industriesUseCases.update(id, data, by),
  },
  role: {
    async current(id) {
      const role = (await securityAdminUseCases.listRolesAndPermissions()).roles.find((item) => item.id === id);
      return role && { ...role, permissionKeys: [...role.permissionKeys].sort() };
    },
    update: (id, data, by) => securityAdminUseCases.updateRole(id, data, by),
    async names() {
      const { permissions } = await securityAdminUseCases.listRolesAndPermissions();
      return new Map(permissions.map(({ key, name }) => [key, name]));
    },
  },
  user: {
    current: async (id) => (await securityAdminUseCases.listUsers()).find((item) => item.id === id),
    update: (id, data, by) => securityAdminUseCases.updateUser(id, data, by),
    async names() {
      // 舊版本可能指向已刪除的角色，只在比較時顯示其名稱與狀態。
      const [active, deleted] = await Promise.all([securityAdminUseCases.listActiveRoles(), securityAdminUseCases.listDeletedRoles()]);
      const names = new Map(active.map(({ id, name }) => [id, name]));
      for (const { id, name } of deleted) names.set(id, `${name}（已刪除）`);
      return names;
    },
  },
};

function toConflict(error: unknown, payload: Snapshot) {
  const { code, meta } = (error ?? {}) as { code?: string; meta?: unknown };
  const duplicate = error instanceof DuplicateTaxonomySlug ? "slug" : error instanceof DuplicateRoleKey ? "key" : undefined;
  if (!duplicate && code !== "P2002") return error;
  const conflicts = uniqueConflictFields(meta);
  const field = duplicate ?? (["slug", "email", "key"] as const).find(
    (name) => conflicts.includes(name) && name in payload,
  );
  if (!field) return conflict("還原的資料與其他項目重複，請先修改該項目再還原");
  return conflict(`${REVISION_FIELD_LABELS[field]}「${String(payload[field])}」已被其他項目（含已刪除的項目）使用，請先修改該項目再還原`);
}

/** 讀取預設設定時也可能建立第一筆資料。 */
async function withConflict<T>(run: () => Promise<T>, payload: Snapshot = {}) {
  try {
    return await run();
  } catch (error) {
    throw toConflict(error, payload);
  }
}

export const revisionResources: Omit<RevisionDependencies, "repository"> = {
  draftPermissions: PAGE_DRAFT_PERMISSIONS,
  newsletterFields: NEWSLETTER_SECTION_FIELDS,
  itemLabels: {
    sections: new Map(Object.entries(HOME_SECTION_LABELS)),
    navItems: new Map(Object.entries(NAV_ITEM_PATHS)),
  },
  getResource(resource) {
    const { current, update, upgrade, names } = adapters[resource];
    return {
      current: (id) => withConflict(() => current(id)),
      update: (id, payload, context, options) => withConflict(() => update(id, payload, context, options), payload),
      upgrade,
      names: names && ((ids, canRead) => withConflict(() => names(ids, canRead))),
    };
  },
};
