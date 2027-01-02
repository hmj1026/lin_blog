import { badRequest, notFoundError } from "@/lib/errors";
import { changedKeys } from "@/modules/site-appearance/client";
import { changedFields, toSnapshot, type RevisionResource, type Snapshot } from "../domain/revision";
import {
  REVISION_FIELD_LABELS, describeKeyedItems, describeServicesField, formatRevisionValue, isBlankChange, type KeyedItem, type RevisionChange,
} from "../domain/revision-labels";
import type { ResourceAdapter, RestoreOptions, RevisionContext, RevisionDependencies } from "./ports";
import { resourcePolicies } from "./resource-policies";

type DescribeOptions = { canReadUnpublishedPosts?: boolean };
type RestoreCapabilities = { canConfigureNewsletter?: boolean | (() => Promise<boolean>) };

function describeForAudit(resource: RevisionResource, from: Snapshot, to: Snapshot): Record<string, unknown> {
  if (resource === "user") return { fromRoleId: from.roleId, toRoleId: to.roleId };
  if (resource === "role") return { affectedCount: (to.permissionKeys as string[]).length };
  if (resource === "homepage") {
    const placementKeys = changedKeys(from.placements as object | undefined, to.placements as object | undefined);
    if (placementKeys.length) return { placementKeys };
  }
  return {};
}

type PostReferences = { postIds?: string[]; caseId?: string };

/** 舊版與目前內容（首頁區塊或整頁）指定的文章和案例一起查詢。 */
function referencedPostIds(contents: Snapshot[]) {
  const holders = contents.flatMap((content) => [content, ...(content.sections ?? []) as PostReferences[]] as PostReferences[]);
  return [...new Set(holders.flatMap(({ postIds = [], caseId }) => caseId ? [...postIds, caseId] : postIds))];
}

/** 工具「用完之後看什麼」指向的文章。 */
const nextPostIds = (contents: Snapshot[]) => contents.flatMap(({ content }) => {
  const next = (content as { next?: { postId?: unknown } } | undefined)?.next;
  return typeof next?.postId === "string" ? [next.postId] : [];
});

export function createRevisionsUseCases(deps: RevisionDependencies) {
  const policies = resourcePolicies(deps.draftPermissions);

  async function loadRevision(resource: RevisionResource, id: string, revisionId: number) {
    const saved = await deps.repository.get(resource, id, revisionId);
    if (!saved) throw notFoundError("變更紀錄不存在，可能已超過保留上限");
    // 合併來源通常已刪除，必須先辨識合併紀錄，再檢查目前內容。
    if (saved.kind === "MERGE") throw badRequest("合併紀錄請在垃圾桶撤銷");
    const adapter = deps.getResource(resource);
    const current = await adapter.current(id);
    if (!current) throw notFoundError("項目不存在或已刪除，請先復原項目");
    const { snapshot, ...revision } = saved;
    const version = toSnapshot(resource, adapter.upgrade?.(snapshot) ?? snapshot);
    const now = toSnapshot(resource, current);
    // 比較與還原看同一份版本內容，還原並發布後才不會顯示假差異
    return { adapter, revision, snapshot: adapter.completeVersion?.(version, now) ?? version, current: now };
  }

  async function loadNames(
    resource: RevisionResource, { names }: ResourceAdapter, contents: Snapshot[], options: DescribeOptions,
  ) {
    if (!names) return new Map<string, string>();
    const ids = resource === "homepage" || resource === "services" ? referencedPostIds(contents)
      : resource === "tool" ? nextPostIds(contents) : [];
    const images = contents.flatMap((content) => Object.values((content.placements ?? {}) as Record<string, { image?: string }>))
      .flatMap(({ image }) => (image ? [image] : []));
    return names(ids, options.canReadUnpublishedPosts === true, [...new Set(images)]);
  }

  async function describeRevision(resource: RevisionResource, id: string, revisionId: number, options: DescribeOptions = {}) {
    const { adapter, revision, snapshot, current } = await loadRevision(resource, id, revisionId);
    const names = await loadNames(resource, adapter, [snapshot, current], options);
    const changes = changedFields(resource, snapshot, current).flatMap((field): RevisionChange[] => {
      const label = REVISION_FIELD_LABELS[field];
      if (field === "sections" || field === "navItems") {
        // 區塊與導覽有相同的識別鍵（about），名稱須分開查。
        return describeKeyedItems(label, snapshot[field] as KeyedItem[], current[field] as KeyedItem[], deps.itemLabels[field], names);
      }
      const listed = adapter.describe?.(field, snapshot, current, names)
        ?? (resource === "services" && describeServicesField(field, snapshot, current));
      if (listed) return listed;
      return [{ label, revision: formatRevisionValue(field, snapshot[field], names), current: formatRevisionValue(field, current[field], names) }];
    });
    // 只在顯示時略過兩邊都空白的差異，還原仍寫入原始值。
    return { ...revision, changes: changes.filter((change) => !isBlankChange(change)) };
  }

  async function restoreRevision(
    resource: RevisionResource, id: string, revisionId: number, context: RevisionContext,
    { canConfigureNewsletter, ...options }: RestoreOptions & RestoreCapabilities = {},
  ) {
    const { adapter, snapshot, current } = await loadRevision(resource, id, revisionId);
    const fields = changedFields(resource, snapshot, current);
    const changed = new Set<string>(fields);
    if (deps.newsletterFields.some((field) => changed.has(field))) {
      const allowed = typeof canConfigureNewsletter === "function" ? await canConfigureNewsletter() : canConfigureNewsletter;
      if (!allowed) return { missingPermission: "subscribers:configure" } as const;
    }

    const restored = { ...current, ...snapshot };
    // 不覆寫其他人剛修改的訂閱設定，只送出這次還原會改變的訂閱欄位。
    const payload = { ...restored };
    for (const field of deps.newsletterFields) {
      if (!changed.has(field)) delete payload[field];
    }
    for (const field of adapter.inheritsPublic ?? []) {
      if (!(field in snapshot)) delete payload[field];
    }
    await adapter.update(id, payload, { ...context, kind: "RESTORE" }, options);
    return { fields, audit: describeForAudit(resource, current, restored) };
  }

  return {
    getResourcePolicy: (resource: RevisionResource) => policies[resource],
    listRevisions: deps.repository.list,
    getRevision: deps.repository.get,
    describeRevision,
    restoreRevision,
  };
}
