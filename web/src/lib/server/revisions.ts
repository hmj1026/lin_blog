import "server-only";

import { requirePermission } from "@/lib/api-utils";
import { badRequest, conflict, notFoundError } from "@/lib/errors";
import { PAGE_DRAFT_PERMISSIONS, pageDraftUseCases, type DraftPage } from "@/modules/page-drafts";
import { industriesUseCases, postsUseCases } from "@/modules/posts";
import { changedFields, revisionsUseCases, toSnapshot, type RevisionContext, type RevisionResource, type Snapshot } from "@/modules/revisions";
import { securityAdminUseCases } from "@/modules/security-admin";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { HOME_SECTION_LABELS, NAV_ITEM_PATHS } from "@/modules/site-appearance/client";
import { sitePagesUseCases } from "@/modules/site-pages";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { NEWSLETTER_SECTION_FIELDS } from "@/modules/newsletter/client";
import { hideUnreadableTitles } from "./featured-post-titles";
import { revisionContext } from "./revision-context";
import { REVISION_FIELD_LABELS, describeKeyedItems, formatRevisionValue, isBlankChange, type RevisionChange } from "./revision-labels";

/** draftRevision 是使用者看到的草稿修訂號，沒有草稿時為 0。 */
type RestoreOptions = { replaceDraft?: boolean; draftRevision?: number };

type Handler = {
  /** 多個權限代表具有任一項即可。 */
  permission: string | string[];
  /** 稽核紀錄使用的資源類型，與該項目平常的紀錄一致。 */
  audit: string;
  /** 是否影響公開頁快取。 */
  affectsPublic: boolean;
  /** 目前內容；不存在或已刪除時回傳 undefined。 */
  current: (id: string) => Promise<object | undefined>;
  /** 走該模組既有的更新流程，驗證與保護規則照常生效。 */
  update: (id: string, payload: never, revision: RevisionContext, options: RestoreOptions) => Promise<unknown>;
  /** 把先前版本保存的內容轉成目前的格式。 */
  upgrade?: (snapshot: Snapshot) => object;
};

const settings = { permission: "settings:manage", affectsPublic: true };

/** 有草稿流程的頁面：還原只放進草稿，發布後才公開。 */
function draftPage(page: DraftPage, published: () => Promise<object>) {
  return {
    permission: PAGE_DRAFT_PERMISSIONS,
    affectsPublic: false,
    current: async () => (await pageDraftUseCases.get(page))?.content ?? published(),
    update: (_id: string, data: never, by: RevisionContext, { replaceDraft = false, draftRevision = 0 }: RestoreOptions) => (
      pageDraftUseCases.restore(page, data, { revision: draftRevision, replace: replaceDraft, editorId: by.actorId })
    ),
  };
}

const HANDLERS: Record<RevisionResource, Handler> = {
  homepage: { ...draftPage("homepage", () => siteAppearanceUseCases.getHomepage()), audit: "site-appearance", upgrade: siteAppearanceUseCases.upgradeHomepage },
  "site-settings": { ...settings, audit: "site-settings", current: () => siteSettingsUseCases.getOrCreateDefault(), update: (_id, data, by) => siteSettingsUseCases.updateDefault(data, by) },
  about: {
    ...draftPage("about", () => siteSettingsUseCases.getOrCreateDefault()),
    audit: "site-settings",
    // 較早儲存的草稿缺少後來新增的欄位，發布時沿用公開值；比較與還原也以同一份內容為「目前」
    current: async () => ({ ...await siteSettingsUseCases.getOrCreateDefault(), ...(await pageDraftUseCases.get("about"))?.content }),
  },
  collaboration: { ...settings, audit: "site-page", current: () => sitePagesUseCases.getCollaboration(), update: (_id, data, by) => sitePagesUseCases.updateCollaboration(data, by) },
  category: {
    permission: "categories:manage", audit: "category", affectsPublic: true,
    current: async (id) => (await postsUseCases.listAllCategories()).find((item) => item.id === id && !item.deletedAt),
    update: postsUseCases.updateCategory,
  },
  tag: {
    permission: "tags:manage", audit: "tag", affectsPublic: true,
    current: async (id) => (await postsUseCases.listAllTags()).find((item) => item.id === id && !item.deletedAt),
    update: postsUseCases.updateTag,
  },
  industry: {
    permission: "settings:manage", audit: "industry", affectsPublic: true,
    current: async (id) => (await industriesUseCases.list()).find((item) => item.id === id && !item.deletedAt),
    update: industriesUseCases.update,
  },
  role: {
    permission: "roles:manage", audit: "role", affectsPublic: false,
    current: async (id) => {
      const role = (await securityAdminUseCases.listRolesAndPermissions()).roles.find((item) => item.id === id);
      return role && { ...role, permissionKeys: [...role.permissionKeys].sort() };
    },
    update: securityAdminUseCases.updateRole,
  },
  user: {
    permission: "users:manage", audit: "user", affectsPublic: false,
    current: async (id) => (await securityAdminUseCases.listUsers()).find((item) => item.id === id),
    update: securityAdminUseCases.updateUser,
  },
};

export const getRevisionHandler = (resource: RevisionResource) => HANDLERS[resource];

async function loadCurrent(resource: RevisionResource, id: string): Promise<Snapshot> {
  const current = await HANDLERS[resource].current(id);
  if (!current) throw notFoundError("項目不存在或已刪除，請先復原項目");
  return toSnapshot(resource, current);
}

async function loadRevision(resource: RevisionResource, id: string, revisionId: number) {
  const revision = await revisionsUseCases.getRevision(resource, id, revisionId);
  if (!revision) throw notFoundError("變更紀錄不存在，可能已超過保留上限");
  if (revision.kind === "MERGE") throw badRequest("合併紀錄請在垃圾桶撤銷");
  // 只採用目前允許的欄位；日後移除的欄位不會被寫回
  return { ...revision, snapshot: toSnapshot(resource, HANDLERS[resource].upgrade?.(revision.snapshot) ?? revision.snapshot) };
}

/** 識別碼對應的名稱，讓畫面不直接顯示內部代碼。 */
async function loadNames(resource: RevisionResource, contents: Snapshot[]): Promise<Map<string, string>> {
  if (resource === "homepage") {
    const sections = contents.flatMap(({ sections }) => (sections ?? []) as Array<{ postIds?: string[]; caseId?: string }>);
    const [categories, posts, noPostAccess] = await Promise.all([
      postsUseCases.listAllCategories(),
      // 精選案例一併查名稱；沒有文章權限的人只看得到「未公開的文章」
      postsUseCases.listFeaturedPostChoices([...new Set(sections.flatMap(({ postIds, caseId }) => [...(postIds ?? []), ...(caseId ? [caseId] : [])]))]),
      requirePermission("posts:write"),
    ]);
    const visible = hideUnreadableTitles(posts, noPostAccess === null);
    return new Map([...categories.map(({ id, name }) => [id, name] as const), ...visible.map(({ id, title }) => [id, title] as const)]);
  }
  if (resource === "role") return new Map((await securityAdminUseCases.listRolesAndPermissions()).permissions.map(({ key, name }) => [key, name]));
  if (resource !== "user") return new Map();
  const [active, deleted] = await Promise.all([securityAdminUseCases.listActiveRoles(), securityAdminUseCases.listDeletedRoles()]);
  return new Map([...active.map(({ id, name }) => [id, name] as const), ...deleted.map(({ id, name }) => [id, `${name}（已刪除）`] as const)]);
}

/** 列出還原後會改變的欄位，以及目前的內容。 */
export async function describeRevision(resource: RevisionResource, id: string, revisionId: number) {
  const [{ snapshot, ...revision }, current] = await Promise.all([loadRevision(resource, id, revisionId), loadCurrent(resource, id)]);
  const names = await loadNames(resource, [snapshot, current]);
  const changes = changedFields(resource, snapshot, current).flatMap((field): RevisionChange[] => {
    const label = REVISION_FIELD_LABELS[field] ?? field;
    if (field === "sections" || field === "navItems") {
      // 區塊與導覽有相同的識別鍵（about），名稱須分開查
      const labels = new Map<string, string>(Object.entries(field === "sections" ? HOME_SECTION_LABELS : NAV_ITEM_PATHS));
      return describeKeyedItems(label, snapshot[field] as never, current[field] as never, labels, names);
    }
    return [{ label, revision: formatRevisionValue(field, snapshot[field], names), current: formatRevisionValue(field, current[field], names) }];
    // 只影響顯示：null 與空字串對讀者沒有差別；還原仍依原始值寫入
  }).filter((change) => !isBlankChange(change));
  return { ...revision, changes };
}

/** 唯一欄位被其他項目使用時，指出衝突的內容；其他錯誤原樣拋出。 */
function toConflict(error: unknown, snapshot: Snapshot): unknown {
  const { code, meta } = (error ?? {}) as { code?: string; meta?: { target?: unknown } };
  if (code !== "P2002") return error;
  const field = ["slug", "email", "key"].find((name) => String(meta?.target).includes(name) && name in snapshot);
  if (!field) return error;
  return conflict(`${REVISION_FIELD_LABELS[field]}「${String(snapshot[field])}」已被其他項目（含已刪除的項目）使用，請先修改該項目再還原`);
}

/** 權限相關的還原須能從稽核看出改成什麼，與平常更新時的紀錄一致。 */
function describeForAudit(resource: RevisionResource, from: Snapshot, to: Snapshot) {
  if (resource === "user") return { fromRoleId: from.roleId, toRoleId: to.roleId };
  if (resource === "role") return { affectedCount: (to.permissionKeys as string[]).length };
  return {};
}

type Restored = { fields: string[]; audit: Record<string, unknown> };

/** 還原並回傳改變的欄位；還原前的內容會另存一筆紀錄。無權限時回傳拒絕的回應。 */
export async function restoreRevision(
  resource: RevisionResource, id: string, revisionId: number, options: RestoreOptions = {},
): Promise<{ denied: Response } | Restored> {
  const { snapshot } = await loadRevision(resource, id, revisionId);
  const current = await loadCurrent(resource, id);
  const fields = changedFields(resource, snapshot, current);
  // 訂閱區塊的開關與文案平常需要另一項權限才能修改，還原不可繞過
  if (fields.some((field) => NEWSLETTER_SECTION_FIELDS.includes(field))) {
    const denied = await requirePermission("subscribers:configure");
    if (denied) return { denied };
  }
  const restored: Snapshot = { ...current, ...snapshot };
  // 沒有改變的訂閱區塊欄位不送出，避免蓋掉剛被有權限者修改的設定
  const payload = Object.fromEntries(
    Object.entries(restored).filter(([field]) => fields.includes(field) || !NEWSLETTER_SECTION_FIELDS.includes(field))
  );
  try {
    await HANDLERS[resource].update(id, payload as never, await revisionContext("RESTORE"), options);
  } catch (error) {
    throw toConflict(error, snapshot);
  }
  return { fields, audit: describeForAudit(resource, current, restored) };
}
