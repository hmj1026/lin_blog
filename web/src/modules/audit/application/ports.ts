import type { AuditSummary } from "../domain/audit-summary";

export type CreateAuditEvent = {
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: AuditSummary;
};

export type AuditEventRecord = CreateAuditEvent & {
  id: string;
  createdAt: Date;
};

export type AuditFilter = {
  since: Date;
  until?: Date;
  actor?: string;
  resource?: string;
};

/** 依時間新到舊（同時間依識別碼）排序時的續讀位置。 */
export type AuditCursor = Pick<AuditEventRecord, "createdAt" | "id">;

export interface AuditRepository {
  create(input: CreateAuditEvent): Promise<{ id: string }>;
  deleteBefore(cutoff: Date): Promise<number>;
  listPage(input: AuditFilter & { skip: number; take: number }): Promise<{ total: number; items: AuditEventRecord[] }>;
  count(filter: AuditFilter): Promise<number>;
  /** 游標之後的一批紀錄；沒有游標時從最新一筆開始。 */
  listAfter(filter: AuditFilter, after: AuditCursor | undefined, take: number): Promise<AuditEventRecord[]>;
}
