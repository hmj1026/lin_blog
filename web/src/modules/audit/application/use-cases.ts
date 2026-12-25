import { sanitizeAuditSummary } from "../domain/audit-summary";
import { loadPage } from "@/lib/pagination-utils";
import type { AuditCursor, AuditEventRecord, AuditFilter, AuditRepository } from "./ports";

export const AUDIT_RETENTION_DAYS = 365;
const EXPORT_BATCH_SIZE = 500;

type AuditQuery = { since?: Date; until?: Date; actor?: string; resource?: string };

/** 清單與匯出共用的條件：起日不早於保存邊界，空白條件視為未指定。 */
function toFilter(input: AuditQuery, now: Date): AuditFilter {
  const retentionSince = new Date(now);
  retentionSince.setUTCDate(retentionSince.getUTCDate() - AUDIT_RETENTION_DAYS);
  return {
    since: input.since && input.since > retentionSince ? input.since : retentionSince,
    until: input.until,
    actor: input.actor?.trim() || undefined,
    resource: input.resource?.trim() || undefined,
  };
}

/** 建立 audit 寫入與 365 天資料保存政策的應用層操作。 */
export function createAuditUseCases({ repo }: { repo: AuditRepository }) {
  /** 分批讀取符合條件的全部紀錄；摘要再經一次允許清單。 */
  async function* rowsOf(filter: AuditFilter): AsyncGenerator<AuditEventRecord> {
    let after: AuditCursor | undefined;
    for (;;) {
      const batch = await repo.listAfter(filter, after, EXPORT_BATCH_SIZE);
      for (const event of batch) yield { ...event, summary: sanitizeAuditSummary(event.summary, event.action) };
      if (batch.length < EXPORT_BATCH_SIZE) return;
      after = batch[batch.length - 1];
    }
  }

  return {
    /** 匯出用：筆數與逐筆讀取共用同一組條件。 */
    exportAuditEvents: (input: AuditQuery, now = new Date()) => {
      const filter = toFilter(input, now);
      return { count: () => repo.count(filter), rows: rowsOf(filter) };
    },

    /** 寫入前只保留經過白名單縮減的非敏感摘要。 */
    recordAuditEvent: (input: {
      actorId: string;
      action: string;
      resourceType: string;
      resourceId: string;
      summary?: unknown;
    }) => repo.create({ ...input, summary: sanitizeAuditSummary(input.summary, input.action) }),

    /** 清除保存期限之前的 audit events。 */
    purgeExpiredAuditEvents: (now = new Date()) => {
      const cutoff = new Date(now);
      cutoff.setUTCDate(cutoff.getUTCDate() - AUDIT_RETENTION_DAYS);
      return repo.deleteBefore(cutoff);
    },

    /** 以 365 天保存邊界提供有界的活動紀錄分頁。 */
    listAuditEvents: async (input: {
      page?: number;
      pageSize?: number;
      since?: Date;
      until?: Date;
      actor?: string;
      resource?: string;
    }, now = new Date()) => {
      const pageSize = Number.isInteger(input.pageSize) && (input.pageSize ?? 0) > 0
        ? Math.min(input.pageSize!, 100)
        : 20;
      const listFilters = toFilter(input, now);
      return loadPage({ page: input.page, pageSize }, (page) =>
        repo.listPage({ ...listFilters, skip: (page - 1) * pageSize, take: pageSize })
      );
    },
  };
}
