import type { InquiryStatus, NotifyStatus } from "../domain/inquiry";
import type { InquiryDetails, InquiryFieldGroup, InquiryService } from "../domain/inquiry-fields";

export type InquiryRecord = {
  id: string;
  submissionId: string;
  typeId: string;
  typeName: string;
  name: string;
  email: string;
  message: string;
  /** 依類型的選填欄位；含個資，不寫入日誌、通知信或稽核。 */
  details: InquiryDetails | null;
  note: string | null;
  status: InquiryStatus;
  consentVersion: string;
  notifyStatus: NotifyStatus | null;
  createdAt: Date;
  /** 處理內容的版本；寄送通知不改變它。 */
  updatedAt: Date;
  expiresAt: Date;
  deletedAt: Date | null;
};

export type NewInquiry = Pick<InquiryRecord,
  "submissionId" | "typeId" | "typeName" | "name" | "email" | "message" | "details" | "consentVersion" | "createdAt" | "expiresAt">;

/** `now` 決定到期界線：到期資料在任何查詢都看不到。 */
export type InquiryFilter = { now: Date; status?: InquiryStatus; typeId?: string; deleted?: boolean };

export interface InquiryRepository {
  existsSubmission(submissionId: string): Promise<boolean>;
  /** 識別碼重複時回傳 `duplicate`，由資料庫唯一約束判定。 */
  create(input: NewInquiry): Promise<{ status: "created"; id: string } | { status: "duplicate" }>;
  list(filter: InquiryFilter, page: { skip: number; take: number }): Promise<{ items: InquiryRecord[]; total: number }>;
  /** 含已刪除的資料，不含到期資料。 */
  findById(id: string, now: Date): Promise<InquiryRecord | null>;
  /** 只更新未刪除、未到期且版本（與指定的目前狀態）相符的資料；回傳新版本，未更新時為 null。 */
  update(
    id: string,
    now: Date,
    data: { status?: InquiryStatus; note?: string | null },
    expected: { updatedAt: Date; status?: InquiryStatus }
  ): Promise<Date | null>;
  /** 封存、已刪除與到期的資料不受影響。 */
  softDelete(id: string, now: Date): Promise<boolean>;
  /** 回傳新版本，未還原時為 null。 */
  restore(id: string, now: Date): Promise<Date | null>;
  latestUnread(now: Date, take: number): Promise<{ total: number; items: InquiryRecord[] }>;
  /** 依收件時間新到舊的下一批；`after` 是上一批的最後一筆。 */
  listBatch(filter: InquiryFilter, after: InquiryRecord | null, take: number): Promise<InquiryRecord[]>;
  count(filter: InquiryFilter): Promise<number>;
  /**
   * 記錄一次寄送嘗試。`notAttemptedSince` 之後已嘗試過時回傳 false 且不記錄；
   * null 代表不限制。檢查與記錄須是同一個原子操作。
   */
  claimNotification(id: string, now: Date, notAttemptedSince: Date | null): Promise<boolean>;
  /** 已寄出（SENT）的紀錄不再改變。 */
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
  fieldGroup: InquiryFieldGroup;
  deletedAt: Date | null;
};

export type InquiryTypeData = Pick<InquiryTypeRecord, "slug" | "name" | "hint" | "enabled" | "sortOrder">
  /** 未提供時新增為 NONE，修改則維持原值。 */
  & Partial<Pick<InquiryTypeRecord, "fieldGroup">>;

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

/** 訪客可詢問的服務，由組裝處接上提供者。 */
export interface OpenServiceReader {
  listOpen(): Promise<InquiryService[]>;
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
