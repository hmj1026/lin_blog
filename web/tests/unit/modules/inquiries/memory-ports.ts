/** 合作聯絡業務規則測試用的記憶體版 ports。 */
import type {
  InquiryFilter,
  InquiryRecord,
  InquiryRepository,
  InquirySettings,
  InquirySettingsRepository,
  InquiryTypeRecord,
  InquiryTypeRepository,
} from "@/modules/inquiries/application/ports";

export const NOW = new Date("2026-12-25T00:00:00.000Z");
export const DAY = 24 * 60 * 60 * 1000;

export function typeRecord(overrides: Partial<InquiryTypeRecord> = {}): InquiryTypeRecord {
  return { id: "type-project", slug: "project", name: "接案合作", hint: "請說明專案內容", sortOrder: 10, enabled: true, fieldGroup: "PROJECT", deletedAt: null, ...overrides };
}

export function inquiryRecord(overrides: Partial<InquiryRecord> = {}): InquiryRecord {
  return {
    id: "inquiry-1", submissionId: "submission-0000000001", typeId: "type-project", typeName: "接案合作",
    name: "王小明", email: "visitor@example.test", message: "想談合作", details: null, note: null, status: "UNREAD",
    consentVersion: "v1", notifyStatus: null, createdAt: NOW, updatedAt: NOW, expiresAt: new Date(NOW.getTime() + 180 * DAY), deletedAt: null,
    ...overrides,
  };
}

export function memoryInquiries(seed: InquiryRecord[] = []) {
  const rows = new Map(seed.map((row) => [row.id, { ...row }]));
  let sequence = rows.size;
  let lastPurgedAt: Date | null = null;
  const attempts = new Map<string, Date>();
  const live = (now: Date) => [...rows.values()].filter((row) => row.expiresAt > now);
  const matching = ({ now, status, typeId, deleted }: InquiryFilter) => live(now)
    .filter((row) => Boolean(row.deletedAt) === Boolean(deleted))
    .filter((row) => !status || row.status === status)
    .filter((row) => !typeId || row.typeId === typeId)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
  const patch = (id: string, data: Partial<InquiryRecord>) => rows.set(id, { ...rows.get(id)!, ...data });

  const repo: InquiryRepository = {
    async existsSubmission(submissionId) {
      return [...rows.values()].some((row) => row.submissionId === submissionId);
    },
    async create(input) {
      if ([...rows.values()].some((row) => row.submissionId === input.submissionId)) return { status: "duplicate" };
      const id = `inquiry-${++sequence}`;
      rows.set(id, { ...input, id, note: null, status: "UNREAD", notifyStatus: null, deletedAt: null, updatedAt: input.createdAt });
      return { status: "created", id };
    },
    async list(filter, page) {
      const items = matching(filter);
      return { items: items.slice(page.skip, page.skip + page.take), total: items.length };
    },
    async findById(id, now) {
      return live(now).find((row) => row.id === id) ?? null;
    },
    async update(id, now, data, expected) {
      const current = live(now).find((row) => row.id === id && !row.deletedAt);
      if (!current || current.updatedAt.getTime() !== expected.updatedAt.getTime()) return null;
      if (expected.status && current.status !== expected.status) return null;
      const updatedAt = new Date(current.updatedAt.getTime() + 1);
      patch(id, { ...data, updatedAt });
      return updatedAt;
    },
    async softDelete(id, now) {
      if (!live(now).some((row) => row.id === id && !row.deletedAt && row.status !== "ARCHIVED")) return false;
      patch(id, { deletedAt: now });
      return true;
    },
    async restore(id, now) {
      const current = live(now).find((row) => row.id === id && row.deletedAt);
      if (!current) return null;
      const updatedAt = new Date(current.updatedAt.getTime() + 1);
      patch(id, { deletedAt: null, updatedAt });
      return updatedAt;
    },
    async latestUnread(now, take) {
      const items = matching({ now, status: "UNREAD" });
      return { total: items.length, items: items.slice(0, take) };
    },
    async listBatch(filter, after, take) {
      const items = matching(filter).filter((row) => !after || row.createdAt < after.createdAt
        || (row.createdAt.getTime() === after.createdAt.getTime() && row.id < after.id));
      return items.slice(0, take);
    },
    async count(filter) {
      return matching(filter).length;
    },
    async claimNotification(id, now, notAttemptedSince) {
      const last = attempts.get(id);
      if (notAttemptedSince && last && last > notAttemptedSince) return false;
      attempts.set(id, now);
      return true;
    },
    async setNotifyStatus(id, notifyStatus) {
      if (rows.get(id)!.notifyStatus === "SENT") return;
      patch(id, { notifyStatus });
    },
    async purgeExpired(now) {
      const expired = [...rows.values()].filter((row) => row.expiresAt <= now);
      for (const row of expired) rows.delete(row.id);
      lastPurgedAt = now;
      return expired.length;
    },
    async lastPurgedAt() {
      return lastPurgedAt;
    },
  };
  return { repo, rows };
}

export function memoryTypes(seed: InquiryTypeRecord[] = [typeRecord()]) {
  const rows = new Map(seed.map((row) => [row.id, { ...row }]));
  let sequence = rows.size;
  const sorted = () => [...rows.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  const taken = (slug: string, except?: string) => [...rows.values()].some((row) => row.slug === slug && row.id !== except);
  const repo: InquiryTypeRepository = {
    async list() {
      return sorted();
    },
    async create(input) {
      if (taken(input.slug)) return { status: "duplicate" };
      const record: InquiryTypeRecord = { fieldGroup: "NONE", ...input, id: `type-${++sequence}`, deletedAt: null };
      rows.set(record.id, record);
      return { status: "saved", record };
    },
    async update(id, input) {
      const current = rows.get(id);
      if (!current || current.deletedAt) return { status: "missing" };
      if (taken(input.slug, id)) return { status: "duplicate" };
      const record = { ...current, ...input };
      rows.set(id, record);
      return { status: "saved", record };
    },
    async setDeleted(id, deletedAt) {
      const current = rows.get(id);
      if (!current || Boolean(current.deletedAt) === Boolean(deletedAt)) return false;
      rows.set(id, { ...current, deletedAt });
      return true;
    },
    async reorder(ids) {
      ids.forEach((id, index) => rows.set(id, { ...rows.get(id)!, sortOrder: (index + 1) * 10 }));
    },
  };
  return { repo, rows };
}

export function memorySettings(overrides: Partial<InquirySettings> = {}) {
  let settings: InquirySettings = {
    showContact: true, showContactForm: true, contactSuccessMessage: null,
    inquiryNotifyEnabled: false, inquiryNotifyEmail: null, ...overrides,
  };
  const repo: InquirySettingsRepository = {
    async get() {
      return { ...settings };
    },
    async update(data) {
      settings = { ...settings, ...data };
      return { ...settings };
    },
  };
  return { repo, current: () => settings };
}
