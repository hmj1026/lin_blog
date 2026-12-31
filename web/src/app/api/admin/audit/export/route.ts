import { z } from "zod";
import { jsonError } from "@/lib/api-utils";
import { parseDate } from "@/lib/admin-search-params";
import type { CsvValue } from "@/lib/csv";
import { formatTaipeiDate, formatTaipeiDateTime } from "@/lib/format";
import { auditedCsvExport, rejectCrossSiteExport } from "@/lib/server/admin-export";
import { EXPORT_PERMISSION, guardedRoute } from "@/lib/server/guarded-route";
import { readLimitedJson } from "@/lib/server/read-limited-json";
import { AUDIT_LEVELS, AUDIT_LEVEL_LABELS, auditUseCases, isAuditResourceType } from "@/modules/audit";

// 公開快取不受影響：匯出只讀取活動紀錄

export const dynamic = "force-dynamic";

const HEADER = ["時間", "Actor", "Action", "Resource 類型", "Resource ID", "安全摘要", "風險等級", "操作者姓名", "描述"];
const MAX_BODY_BYTES = 4096;
const MAX_TEXT_LENGTH = 100;

/** 只接受真實存在的 YYYY-MM-DD；`2026-02-31` 之類會被進位的日期視為不認得。 */
const isDay = (value: string) => {
  const date = parseDate(value);
  return date !== undefined && formatTaipeiDate(date) === value;
};
const day = z.string().refine((value) => value === "" || isDay(value), "日期格式不正確").optional();
const keyword = z.string().max(MAX_TEXT_LENGTH, "篩選文字過長").optional();
// 嚴格比對欄位：拼錯的條件不可被忽略，否則匯出範圍比預期大
const bodySchema = z.strictObject({
  from: day, to: day, actor: keyword, resource: keyword,
  type: z.string().refine((value) => value === "" || isAuditResourceType(value), "內容類型不正確").optional(),
  level: z.enum(["", ...AUDIT_LEVELS]).optional(),
});

async function* toCsvRows(events: ReturnType<typeof auditUseCases.exportAuditEvents>["rows"]): AsyncGenerator<CsvValue[]> {
  for await (const event of events) {
    yield [
      formatTaipeiDateTime(event.createdAt), event.actorId, event.action,
      event.resourceType, event.resourceId, JSON.stringify(event.summary),
      AUDIT_LEVEL_LABELS[event.level], event.actorName, event.description,
    ];
  }
}

/** POST — 依活動紀錄頁目前的篩選匯出。稽核寫入成功才開始輸出。 */
export async function POST(request: Request) {
  return guardedRoute(request, ["audit:view", EXPORT_PERMISSION], "admin.audit.export_failed", async () => {
    const foreign = rejectCrossSiteExport(request);
    if (foreign) return foreign;
    const body = bodySchema.safeParse(await readLimitedJson(request, MAX_BODY_BYTES));
    if (!body.success) return jsonError("篩選條件不正確", 400);
    const { from, to, type } = body.data;
    const level = body.data.level || undefined;
    const actor = body.data.actor?.trim();
    const resource = body.data.resource?.trim();

    // 上界固定在寫入本次稽核之前，匯出內容與記下的筆數不含這次匯出
    const asOf = new Date(Date.now() - 1);
    const until = parseDate(to, true);
    const events = auditUseCases.exportAuditEvents({
      since: parseDate(from), until: until && until < asOf ? until : asOf, actor, resource, type, level,
    });
    return auditedCsvExport({
      audit: {
        action: "audit.exported", resourceType: "audit-log",
        // Actor 與 Resource 是自由輸入，可能含 Email 等個資，只記有沒有使用
        summary: {
          affectedCount: await events.count(),
          ...(from ? { filterFrom: from } : {}),
          ...(to ? { filterTo: to } : {}),
          filterActor: Boolean(actor),
          filterResource: Boolean(resource),
          ...(type ? { filterType: type } : {}),
          ...(level ? { filterLevel: level } : {}),
        },
      },
      filenamePrefix: "audit",
      header: HEADER,
      rows: toCsvRows(events.rows),
      interruptedEvent: "admin.audit.export_interrupted",
    });
  });
}
