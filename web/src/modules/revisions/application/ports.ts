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
