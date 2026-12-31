import type { AuditAction, AuditLevel } from "../domain/audit-actions";
import type { FoundTarget } from "../domain/audit-resources";
import type { AuditSummary } from "../domain/audit-summary";

export type CreateAuditEvent = {
  actorId: string;
  action: AuditAction;
  resourceType: string;
  resourceId: string;
  summary: AuditSummary;
};

/** 讀出的紀錄可能含已停用的舊動作。 */
export type AuditEventRecord = Omit<CreateAuditEvent, "action"> & {
  action: string;
  id: string;
  createdAt: Date;
};

export type AuditFilter = {
  since: Date;
  until?: Date;
  actor?: string;
  resource?: string;
  /** 內容類型，完全相符。 */
  type?: string;
  level?: AuditLevel;
};

export type AuditActorTotals = { actorId: string; total: number; high: number; lastAt: Date };
export type AuditActor = { id: string; name: string | null; deleted: boolean };

/** 依時間新到舊（同時間依識別碼）排序時的續讀位置。 */
export type AuditCursor = Pick<AuditEventRecord, "createdAt" | "id">;

export interface AuditRepository {
  create(input: CreateAuditEvent): Promise<{ id: string }>;
  deleteBefore(cutoff: Date): Promise<number>;
  listPage(input: AuditFilter & { skip: number; take: number }): Promise<{ total: number; items: AuditEventRecord[] }>;
  count(filter: AuditFilter): Promise<number>;
  /** 游標之後的一批紀錄；沒有游標時從最新一筆開始。 */
  listAfter(filter: AuditFilter, after: AuditCursor | undefined, take: number): Promise<AuditEventRecord[]>;
  /** 期間內每位操作者的次數，最近操作的在前。 */
  summarizeActors(period: Pick<AuditFilter, "since" | "until">): Promise<AuditActorTotals[]>;
  /** 操作者的姓名；含已停用的帳號，查不到的不回傳。 */
  listActors(ids: string[]): Promise<AuditActor[]>;
  /** 仍存在的對象，鍵為 `類型:識別碼`。 */
  findTargets(targets: Array<{ type: string; id: string }>): Promise<Map<string, FoundTarget>>;
}
