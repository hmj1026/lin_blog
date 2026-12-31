import { z } from "zod";
import { badRequest, conflict, notFoundError } from "@/lib/errors";
import { loadPage } from "@/lib/pagination-utils";
import {
  INQUIRY_LIMITS,
  INQUIRY_STATUSES,
  isExpiringSoon,
  isInquiryStatus,
  maskEmail,
  type InquiryStatus,
} from "../domain/inquiry";
import type { InquiryRecord, InquiryRepository } from "./ports";

export const INQUIRY_PAGE_SIZE = 20;
export const LATEST_UNREAD_LIMIT = 5;
const EXPORT_BATCH_SIZE = 200;

export type InquiryListFilter = { status?: InquiryStatus; typeId?: string; deleted?: boolean };

export type InquiryListItem = Pick<InquiryRecord, "id" | "name" | "typeName" | "status" | "createdAt" | "expiresAt" | "deletedAt">
  & { maskedEmail: string; expiringSoon: boolean };

const version = z.iso.datetime();
/** 只送有變動的欄位；`markRead` 是另一種操作，只適用目前未讀的資料。 */
const updateSchema = z.union([
  z.object({ markRead: z.literal(true), updatedAt: version }).strict(),
  z.object({
    status: z.enum(INQUIRY_STATUSES).optional(),
    note: z.string().max(INQUIRY_LIMITS.note).optional(),
    updatedAt: version,
  }).strict().refine((value) => value.status !== undefined || value.note !== undefined),
]);

const stale = () => conflict("這筆聯絡已被更新，請重新載入後再儲存；你輸入的內容仍保留。");

/** 網址或查詢參數轉成篩選條件；不認得的值視為未篩選。 */
export function toInquiryFilter(input: { status?: string | null; typeId?: string | null }): InquiryListFilter {
  const status = input.status === "CLOSED" ? "ARCHIVED" : input.status;
  return {
    status: isInquiryStatus(status) ? status : undefined,
    typeId: input.typeId?.slice(0, 64) || undefined,
  };
}

const missing = () => notFoundError("找不到這筆聯絡，可能已刪除或超過保存期限");

export function createInquiryHandling(deps: { inquiries: InquiryRepository; now: () => Date }) {
  const toListItem = (record: InquiryRecord, now: Date): InquiryListItem => ({
    id: record.id,
    name: record.name,
    maskedEmail: maskEmail(record.email),
    typeName: record.typeName,
    status: record.status,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    deletedAt: record.deletedAt,
    expiringSoon: isExpiringSoon(record, now),
  });

  return {
    /** 清單只回傳遮蔽後的 Email，不含內容與備註。 */
    async list({ page, ...filter }: InquiryListFilter & { page?: number }) {
      const now = deps.now();
      const result = await loadPage({ page, pageSize: INQUIRY_PAGE_SIZE }, (current) =>
        deps.inquiries.list({ ...filter, now }, { skip: (current - 1) * INQUIRY_PAGE_SIZE, take: INQUIRY_PAGE_SIZE })
      );
      return { ...result, items: result.items.map((record) => toListItem(record, now)) };
    },

    async detail(id: string) {
      const record = await deps.inquiries.findById(id, deps.now());
      if (!record) throw missing();
      return record;
    },

    /** 回傳異動的欄位名、前後狀態供稽核（不含內容）與新版本。 */
    async update(id: string, input: unknown) {
      const parsed = updateSchema.safeParse(input);
      if (!parsed.success) throw badRequest(`狀態不正確，或備註超過 ${INQUIRY_LIMITS.note} 字`);
      const now = deps.now();
      const current = await deps.inquiries.findById(id, now);
      if (!current || current.deletedAt) throw missing();

      const change = "markRead" in parsed.data ? { status: "READ" as const, note: undefined } : parsed.data;
      const { status, note } = change;
      const data = { ...(status ? { status } : {}), ...(note === undefined ? {} : { note: note.trim() || null }) };
      const expected = {
        updatedAt: new Date(parsed.data.updatedAt),
        ...("markRead" in parsed.data ? { status: "UNREAD" as const } : {}),
      };
      const updatedAt = await deps.inquiries.update(id, now, data, expected);
      if (!updatedAt) throw stale();
      const changedFields = [
        ...(status && status !== current.status ? ["status"] : []),
        ...(note !== undefined && (note.trim() || null) !== current.note ? ["note"] : []),
      ];
      return { fromStatus: current.status, toStatus: status ?? current.status, changedFields, updatedAt };
    },

    async remove(id: string) {
      const now = deps.now();
      if (await deps.inquiries.softDelete(id, now)) return;
      const current = await deps.inquiries.findById(id, now);
      if (current && !current.deletedAt && current.status === "ARCHIVED") throw conflict("封存的資料不能刪除，請先解除封存");
      throw missing();
    },

    async restore(id: string) {
      const updatedAt = await deps.inquiries.restore(id, deps.now());
      if (!updatedAt) throw missing();
      return { updatedAt };
    },

    /** 儀表板用：只含類型與收件時間。 */
    async unreadSummary() {
      const { total, items } = await deps.inquiries.latestUnread(deps.now(), LATEST_UNREAD_LIMIT);
      return { total, latest: items.map(({ id, typeName, createdAt }) => ({ id, typeName, createdAt })) };
    },

    /** 後台選單用：只計數，條件與未讀清單相同。 */
    unreadCount() {
      return deps.inquiries.count({ status: "UNREAD", deleted: false, now: deps.now() });
    },

    exportCount(filter: InquiryListFilter) {
      return deps.inquiries.count({ status: filter.status, typeId: filter.typeId, deleted: false, now: deps.now() });
    },

    /** 分批讀取未刪除且未到期的資料；時間界線固定在開始匯出時。 */
    async *exportRows(filter: InquiryListFilter) {
      const query = { status: filter.status, typeId: filter.typeId, deleted: false, now: deps.now() };
      let after: InquiryRecord | null = null;
      do {
        const batch: InquiryRecord[] = await deps.inquiries.listBatch(query, after, EXPORT_BATCH_SIZE);
        yield* batch;
        after = batch.length === EXPORT_BATCH_SIZE ? batch[batch.length - 1] : null;
      } while (after);
    },

    purgeExpired: (now: Date) => deps.inquiries.purgeExpired(now),
    lastPurgedAt: () => deps.inquiries.lastPurgedAt(),
  };
}
