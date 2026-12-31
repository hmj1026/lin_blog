import { auditLevelOf, describeAuditEvent, type AuditLevel } from "../domain/audit-actions";
import { SYSTEM_ACTOR_ID, auditTargetOf, needsLookup, type AuditTarget } from "../domain/audit-resources";
import { sanitizeAuditSummary } from "../domain/audit-summary";
import { loadPage } from "@/lib/pagination-utils";
import type { AuditActorTotals, AuditCursor, AuditEventRecord, AuditFilter, AuditRepository, CreateAuditEvent } from "./ports";

export const AUDIT_RETENTION_DAYS = 365;
const EXPORT_BATCH_SIZE = 500;

export type AuditQuery = { since?: Date; until?: Date; actor?: string; resource?: string; type?: string; level?: AuditLevel };
/** 可直接呈現的紀錄；等級、姓名與描述都在讀取時產生。 */
export type AuditEventView = AuditEventRecord & { level: AuditLevel; actorName: string; description: string };
export type AuditListItem = AuditEventView & { target: AuditTarget };
export type AuditActorSummary = AuditActorTotals & { actorName: string };

/** 清單、匯出與儀表板筆數共用的條件：起日不早於保存邊界，空白條件視為未指定。 */
function toFilter(input: AuditQuery, now: Date): AuditFilter {
  const retentionSince = new Date(now);
  retentionSince.setUTCDate(retentionSince.getUTCDate() - AUDIT_RETENTION_DAYS);
  return {
    since: input.since && input.since > retentionSince ? input.since : retentionSince,
    until: input.until,
    actor: input.actor?.trim() || undefined,
    resource: input.resource?.trim() || undefined,
    ...(input.type ? { type: input.type } : {}),
    ...(input.level ? { level: input.level } : {}),
  };
}

/** 建立 audit 寫入與 365 天資料保存政策的應用層操作。 */
export function createAuditUseCases({ repo }: { repo: AuditRepository }) {
  /** 操作者識別碼對應的顯示名稱。 */
  async function actorNames(ids: string[]) {
    const actors = new Map((await repo.listActors([...new Set(ids)])).map((actor) => [actor.id, actor]));
    return (id: string) => {
      if (id === SYSTEM_ACTOR_ID) return "系統";
      const actor = actors.get(id);
      // 沒有姓名時附識別碼末 6 碼，選單與摘要才分得出不同的人
      const suffix = `（${id.slice(-6)}）`;
      return actor ? `${actor.name || `未設定姓名${suffix}`}${actor.deleted ? "（已停用）" : ""}` : `未知操作者${suffix}`;
    };
  }

  /** 摘要再經一次允許清單，並補上等級、姓名與描述。 */
  async function toViews(events: AuditEventRecord[]): Promise<AuditEventView[]> {
    const nameOf = await actorNames(events.map(({ actorId }) => actorId));
    return events.map((event) => {
      const summary = sanitizeAuditSummary(event.summary, event.action);
      return {
        ...event, summary, level: auditLevelOf(event.action), actorName: nameOf(event.actorId),
        description: describeAuditEvent({ action: event.action, summary }),
      };
    });
  }

  /** 分批讀取符合條件的全部紀錄。 */
  async function* rowsOf(filter: AuditFilter): AsyncGenerator<AuditEventView> {
    let after: AuditCursor | undefined;
    for (;;) {
      const batch = await repo.listAfter(filter, after, EXPORT_BATCH_SIZE);
      yield* await toViews(batch);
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
    recordAuditEvent: (input: Omit<CreateAuditEvent, "summary"> & { summary?: unknown }) => repo.create({ ...input, summary: sanitizeAuditSummary(input.summary, input.action) }),

    /** 清除保存期限之前的 audit events。 */
    purgeExpiredAuditEvents: (now = new Date()) => {
      const cutoff = new Date(now);
      cutoff.setUTCDate(cutoff.getUTCDate() - AUDIT_RETENTION_DAYS);
      return repo.deleteBefore(cutoff);
    },

    /** 與清單相同條件的總筆數。 */
    countAuditEvents: (input: AuditQuery, now = new Date()) => repo.count(toFilter(input, now)),

    /** 期間內每位操作者的次數；只受日期影響，不受其他篩選影響。 */
    listActorSummary: async (period: Pick<AuditQuery, "since" | "until">, now = new Date()): Promise<AuditActorSummary[]> => {
      const { since, until } = toFilter(period, now);
      const totals = await repo.summarizeActors({ since, until });
      const nameOf = await actorNames(totals.map(({ actorId }) => actorId));
      return totals.map((row) => ({ ...row, actorName: nameOf(row.actorId) }));
    },

    /** 以 365 天保存邊界提供有界的活動紀錄分頁；`permissions` 決定可查看名稱與連結的對象。 */
    listAuditEvents: async (input: AuditQuery & { page?: number; pageSize?: number; permissions?: string[] }, now = new Date()) => {
      const pageSize = Number.isInteger(input.pageSize) && (input.pageSize ?? 0) > 0
        ? Math.min(input.pageSize!, 100)
        : 20;
      const listFilters = toFilter(input, now);
      const { items, ...pagination } = await loadPage({ page: input.page, pageSize }, (page) =>
        repo.listPage({ ...listFilters, skip: (page - 1) * pageSize, take: pageSize })
      );
      const permissions = input.permissions ?? [];
      const views = await toViews(items);
      const targets = await repo.findTargets(views
        .filter((event) => needsLookup(event, permissions))
        .map(({ resourceType, resourceId }) => ({ type: resourceType, id: resourceId })));
      return {
        ...pagination,
        items: views.map((event): AuditListItem => ({
          ...event, target: auditTargetOf(event, targets.get(`${event.resourceType}:${event.resourceId}`), permissions),
        })),
      };
    },
  };
}
