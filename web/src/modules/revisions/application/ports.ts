import type { RevisionKind, RevisionResource, Snapshot } from "../domain/revision";

/** 誰、以什麼方式造成變更；由 API route 傳入。 */
export type RevisionContext = { actorId: string | null; kind?: Exclude<RevisionKind, "MERGE"> };

export type RevisionSummary = {
  id: number;
  kind: RevisionKind;
  /** 操作者的名稱或 Email；帳號已不存在時為 null。 */
  actor: string | null;
  createdAt: Date;
};

export type RevisionDetail = RevisionSummary & { snapshot: Snapshot };

export interface RevisionRepository {
  list(resource: RevisionResource, resourceId: string): Promise<RevisionSummary[]>;
  get(resource: RevisionResource, resourceId: string, id: number): Promise<RevisionDetail | null>;
}

/** draftRevision 是使用者看到的草稿修訂號，沒有草稿時為 0。 */
export type RestoreOptions = { replaceDraft?: boolean; draftRevision?: number };

export interface ResourceAdapter {
  /** 不存在或已刪除時回傳 undefined。 */
  current(id: string): Promise<object | undefined>;
  update(id: string, payload: Snapshot, context: RevisionContext, options: RestoreOptions): Promise<unknown>;
  upgrade?(snapshot: Snapshot): object;
  names?(postIds: string[], canReadUnpublishedPosts: boolean): Promise<ReadonlyMap<string, string>>;
}

export interface RevisionDependencies {
  repository: RevisionRepository;
  getResource(resource: RevisionResource): ResourceAdapter;
  draftPermissions: string[];
  newsletterFields: readonly string[];
  itemLabels: Record<"sections" | "navItems", ReadonlyMap<string, string>>;
}
