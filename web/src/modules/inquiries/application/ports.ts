import type { InquiryStatus, NotifyStatus } from "../domain/inquiry";

export type InquiryRecord = {
  id: string;
  submissionId: string;
  typeId: string;
  typeName: string;
  name: string;
  email: string;
  message: string;
  note: string | null;
  status: InquiryStatus;
  consentVersion: string;
  notifyStatus: NotifyStatus | null;
  createdAt: Date;
  expiresAt: Date;
  deletedAt: Date | null;
};

export type NewInquiry = Pick<InquiryRecord,
  "submissionId" | "typeId" | "typeName" | "name" | "email" | "message" | "consentVersion" | "createdAt" | "expiresAt">;

/** `now` 決定到期界線：到期資料在任何查詢都看不到。 */
export type InquiryFilter = { now: Date; status?: InquiryStatus; typeId?: string; deleted?: boolean };

export interface InquiryRepository {
  existsSubmission(submissionId: string): Promise<boolean>;
  /** 識別碼重複時回傳 `duplicate`，由資料庫唯一約束判定。 */
  create(input: NewInquiry): Promise<{ status: "created"; id: string } | { status: "duplicate" }>;
  list(filter: InquiryFilter, page: { skip: number; take: number }): Promise<{ items: InquiryRecord[]; total: number }>;
  /** 含已刪除的資料，不含到期資料。 */
  findById(id: string, now: Date): Promise<InquiryRecord | null>;
  /** 只更新未刪除且未到期的資料。 */
  update(id: string, now: Date, data: { status?: InquiryStatus; note?: string | null }): Promise<boolean>;
  /** 封存、已刪除與到期的資料不受影響。 */
  softDelete(id: string, now: Date): Promise<boolean>;
  restore(id: string, now: Date): Promise<boolean>;
  latestUnread(now: Date, take: number): Promise<{ total: number; items: InquiryRecord[] }>;
  /** 依收件時間新到舊的下一批；`after` 是上一批的最後一筆。 */
  listBatch(filter: InquiryFilter, after: InquiryRecord | null, take: number): Promise<InquiryRecord[]>;
  count(filter: InquiryFilter): Promise<number>;
  setNotifyStatus(id: string, status: NotifyStatus): Promise<void>;
  /** 永久刪除到期資料並記錄清除時間，回傳筆數。 */
  purgeExpired(now: Date): Promise<number>;
  lastPurgedAt(): Promise<Date | null>;
}

export type InquiryTypeRecord = {
  id: string;
  slug: string;
  name: string;
  hint: string | null;
  sortOrder: number;
  enabled: boolean;
  deletedAt: Date | null;
};

export type InquiryTypeData = Pick<InquiryTypeRecord, "slug" | "name" | "hint" | "enabled" | "sortOrder">;

export type SaveTypeResult =
  | { status: "saved"; record: InquiryTypeRecord }
  | { status: "duplicate" }
  | { status: "missing" };

export interface InquiryTypeRepository {
  /** 含已刪除的類型，依排序值。 */
  list(): Promise<InquiryTypeRecord[]>;
  create(input: InquiryTypeData): Promise<SaveTypeResult>;
  update(id: string, input: Omit<InquiryTypeData, "sortOrder">): Promise<SaveTypeResult>;
  /** 狀態已是目標值或找不到時回傳 false。 */
  setDeleted(id: string, deletedAt: Date | null): Promise<boolean>;
  reorder(ids: string[]): Promise<void>;
}

export type InquirySettings = {
  showContact: boolean;
  showContactForm: boolean;
  contactSuccessMessage: string | null;
  inquiryNotifyEnabled: boolean;
  /** 不公開；只供通知與後台判斷是否已設定。 */
  inquiryNotifyEmail: string | null;
};

export type InquirySettingsUpdate = Partial<Omit<InquirySettings, "showContact">>;

export interface InquirySettingsRepository {
  get(): Promise<InquirySettings>;
  update(data: InquirySettingsUpdate): Promise<InquirySettings>;
}
