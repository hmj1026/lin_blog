import { conflict } from "@/lib/errors";
import { uniqueConflictFields } from "@/lib/prisma-errors";
import { mediaUseCases } from "@/modules/media";
import { NEWSLETTER_SECTION_FIELDS } from "@/modules/newsletter/client";
import { PAGE_DRAFT_PERMISSIONS, isDraftPage, pageDraftUseCases, type DraftPage } from "@/modules/page-drafts";
import { DuplicateTaxonomySlug, industriesUseCases, isReadablePost, postsUseCases } from "@/modules/posts";
import { DuplicateRoleKey, securityAdminUseCases } from "@/modules/security-admin";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import {
  blankMissingLayoutKeys, fillAddedFields, HOME_SECTION_LABELS, LAYOUT_DRAFT_KEYS, mergeLayoutContent, NAV_ITEM_PATHS,
  publicPageSwitches, type Homepage,
} from "@/modules/site-appearance/client";
import { sitePagesUseCases } from "@/modules/site-pages";
import { describeToolContent, toolDraftUseCases, toolsUseCases } from "@/modules/tools";
import { siteSettingsUseCases } from "@/modules/site-settings";
import type { ResourceAdapter, RevisionDependencies } from "../application/ports";
import type { RevisionResource, Snapshot } from "../domain/revision";
import { REVISION_FIELD_LABELS } from "../domain/revision-labels";
import { describeLayoutField } from "./describe-layout";

type PageSource = Pick<ResourceAdapter, "upgrade" | "names" | "describe" | "inheritsPublic" | "completeVersion"> & {
  publicContent: () => Promise<object>;
  /** 草稿疊在公開內容上的方式；預設整個欄位取代。 */
  merge?: (published: object, draft: object | undefined) => object;
  /** 補齊較早儲存的草稿沒有的內容，未填完的值維持原樣。 */
  fill?: (content: object) => object;
};

/** 指定的文章與案例名稱；沒有文章權限時不透露未公開的標題。 */
async function postNames(ids: string[], canReadUnpublishedPosts: boolean) {
  const posts = await postsUseCases.listActiveFeaturedPostMetadata(ids);
  return posts.map((post): [string, string] => {
    // 案例頁可能整體關閉，案例一律依文章權限顯示標題
    const readable = post.type === "ARTICLE" && isReadablePost(post, { allowDraft: false });
    return [post.id, canReadUnpublishedPosts || readable ? post.title : "未公開的文章"];
  });
}

/** 首頁挑選的工具名稱；沒有文章權限時不透露未上架工具的名稱。 */
async function toolNames(canReadUnpublishedPosts: boolean) {
  return (await toolsUseCases.listAdmin()).map(({ id, published, content }): [string, string] => (
    [id, published || canReadUnpublishedPosts ? String((content as { name?: unknown }).name ?? "") : "未公開的工具"]
  ));
}

/** 版面圖片網址對應的檔名；變更紀錄不顯示儲存路徑。 */
async function uploadNames(images: string[]) {
  return Promise.all(images.map(async (image): Promise<[string, string]> => {
    const upload = image.startsWith("/api/files/") ? await mediaUseCases.getUploadById(image.slice("/api/files/".length)) : null;
    return [image, upload ? `${upload.originalName}${upload.deletedAt ? "（已刪除）" : ""}` : "找不到的圖片"];
  }));
}

const pages: Record<DraftPage, PageSource> = {
  homepage: {
    publicContent: async () => ({
      ...publicPageSwitches(await siteSettingsUseCases.getDefault()), ...await siteAppearanceUseCases.getHomepage(),
      ...await siteAppearanceUseCases.getLayoutContent(),
    }),
    describe: describeLayoutField,
    inheritsPublic: LAYOUT_DRAFT_KEYS,
    merge: mergeLayoutContent,
    completeVersion: blankMissingLayoutKeys,
    fill: (content) => fillAddedFields(content as Homepage),
    upgrade: (snapshot) => siteAppearanceUseCases.upgradeHomepage(snapshot),
    async names(ids, canReadUnpublishedPosts, images = []) {
      const [categories, posts, { services }, files, tools] = await Promise.all([
        postsUseCases.listActiveCategories(), postNames(ids, canReadUnpublishedPosts), sitePagesUseCases.getServices(),
        uploadNames(images), toolNames(canReadUnpublishedPosts),
      ]);
      return new Map([
        ...[...categories, ...services].map(({ id, name }): [string, string] => [id, name]), ...posts, ...tools, ...files,
      ]);
    },
  },
  about: { publicContent: () => siteSettingsUseCases.getOrCreateDefault() },
  collaboration: { publicContent: () => sitePagesUseCases.getCollaboration() },
  services: {
    publicContent: () => sitePagesUseCases.getServices(),
    names: async (ids, canReadUnpublishedPosts) => new Map(await postNames(ids, canReadUnpublishedPosts)),
  },
};

/** 與草稿比較，還原也只放進草稿；舊草稿缺少後來新增的欄位，與發布流程一樣沿用公開值。 */
function draftAdapter(page: DraftPage): ResourceAdapter {
  const {
    publicContent, fill = (content) => content, merge = (published, draft) => ({ ...published, ...draft }), ...rest
  } = pages[page];
  return {
    ...rest,
    current: async () => fill(merge(await publicContent(), (await pageDraftUseCases.get(page))?.content)),
    update: (_id, data, by, { replaceDraft = false, draftRevision = 0 }) =>
      pageDraftUseCases.restore(page, data, { revision: draftRevision, replace: replaceDraft, editorId: by.actorId }),
  };
}

/** 還原時直接更新的項目；型別排除有草稿流程的頁面，避免還原略過草稿。 */
const directAdapters: Record<Exclude<RevisionResource, DraftPage>, ResourceAdapter> = {
  tool: {
    async current(id) {
      const tool = await toolsUseCases.getAdmin(id);
      if (!tool) return undefined;
      const draft = await toolDraftUseCases.get(id);
      return draft ? draft.content as object : { slug: tool.slug, content: tool.content };
    },
    update: (id, data, by, { replaceDraft = false, draftRevision = 0 }) =>
      toolDraftUseCases.restore(id, data as { slug: string; content: unknown }, { revision: draftRevision, replace: replaceDraft, editorId: by.actorId }),
    describe(field, previous, current) {
      if (field !== "content") return null;
      return [{ label: "工具內容", revision: describeToolContent(previous.content), current: describeToolContent(current.content) }];
    },
  },
  "site-settings": {
    current: () => siteSettingsUseCases.getOrCreateDefault(),
    update: (_id, data, by) => siteSettingsUseCases.updateDefault(data, by),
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
    const { current, update, upgrade, names, describe, inheritsPublic, completeVersion } = isDraftPage(resource)
      ? draftAdapter(resource) : directAdapters[resource];
    return {
      current: (id) => withConflict(() => current(id)),
      update: (id, payload, context, options) => withConflict(() => update(id, payload, context, options), payload),
      upgrade,
      describe,
      inheritsPublic,
      completeVersion,
      names: names && ((ids, canRead, images) => withConflict(() => names(ids, canRead, images))),
    };
  },
};
