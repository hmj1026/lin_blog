/**
 * Prisma `NewsletterSubscription` row 與 application aggregate 之間的唯一映射。
 * Credential 只包含 hash 與重建中繼資料，opaque token 永不進入此邊界。
 */
import type {
  NewsletterCredential,
  NewsletterSubscriptionRecord,
} from "../../application/ports";
import type { NewsletterSubscriptionStatus } from "../../domain";
import { isNewsletterPlacement } from "../../domain/placement";

/** Prisma read path 使用的完整 NewsletterSubscription aggregate 欄位白名單。 */
export const newsletterSubscriptionRecordSelect = {
  id: true,
  name: true,
  email: true,
  status: true,
  requestedAt: true,
  requestId: true,
  requestSource: true,
  requestNoticeVersion: true,
  requestRetentionDays: true,
  requestExpiresAt: true,
  requestFirstAcceptedAt: true,
  requestInitialDeliveryId: true,
  retentionHeld: true,
  subscribePlacement: true,
  confirmedAt: true,
  lastUnsubscribedAt: true,
  consentNoticeVersion: true,
  confirmationTokenHash: true,
  confirmationNonce: true,
  confirmationIssuedAt: true,
  confirmationExpiresAt: true,
  confirmationDeliveryRequestedAt: true,
  managementTokenHash: true,
  managementNonce: true,
  managementIssuedAt: true,
  managementExpiresAt: true,
  managementDeliveryRequestedAt: true,
  createdAt: true,
} as const;

type NewsletterSubscriptionRow = {
  id: string;
  name: string | null;
  email: string;
  status: NewsletterSubscriptionStatus;
  requestedAt: Date;
  requestId?: string | null;
  requestSource?: string | null;
  requestNoticeVersion?: string | null;
  requestRetentionDays?: number | null;
  requestExpiresAt?: Date | null;
  requestFirstAcceptedAt?: Date | null;
  requestInitialDeliveryId?: string | null;
  retentionHeld?: boolean;
  subscribePlacement?: string | null;
  confirmedAt: Date | null;
  lastUnsubscribedAt: Date | null;
  consentNoticeVersion: string;
  confirmationTokenHash: string | null;
  confirmationNonce: string | null;
  confirmationIssuedAt: Date | null;
  confirmationExpiresAt: Date | null;
  confirmationDeliveryRequestedAt: Date | null;
  managementTokenHash: string | null;
  managementNonce: string | null;
  managementIssuedAt: Date | null;
  managementExpiresAt: Date | null;
  managementDeliveryRequestedAt: Date | null;
  createdAt: Date;
};

type CredentialColumns = Readonly<{
  tokenHash: string | null;
  nonce: string | null;
  issuedAt: Date | null;
  expiresAt: Date | null;
  deliveryRequestedAt: Date | null;
}>;

/** 將 nullable DB 欄位轉成全有或全無的 credential value object。 */
function toCredential(
  purpose: "confirmation" | "management",
  columns: CredentialColumns
): NewsletterCredential | null {
  const values = Object.values(columns);
  if (values.every((value) => value === null)) return null;
  if (values.some((value) => value === null)) {
    throw new Error(`Incomplete ${purpose} credential metadata`);
  }
  return {
    tokenHash: columns.tokenHash as string,
    nonce: columns.nonce as string,
    issuedAt: columns.issuedAt as Date,
    expiresAt: columns.expiresAt as Date,
    deliveryRequestedAt: columns.deliveryRequestedAt as Date,
  };
}

/** 將新版輪次欄位轉成完整快照；legacy 保持無資格。 */
function toSubscriptionRequest(row: NewsletterSubscriptionRow): NewsletterSubscriptionRecord["request"] {
  if (!row.requestId) return null;
  if ((row.requestSource !== "DEFERRED" && row.requestSource !== "ONLINE") ||
      !row.requestNoticeVersion || !row.requestRetentionDays || !row.requestExpiresAt) {
    throw new Error("Incomplete newsletter request metadata");
  }
  return {
    id: row.requestId, source: row.requestSource, noticeVersion: row.requestNoticeVersion,
    retentionDays: row.requestRetentionDays, expiresAt: row.requestExpiresAt,
    firstAcceptedAt: row.requestFirstAcceptedAt ?? null,
    initialDeliveryId: row.requestInitialDeliveryId ?? null,
  };
}

/** 將 Prisma NewsletterSubscription row 轉成 application aggregate。 */
export function toNewsletterSubscriptionRecord(row: NewsletterSubscriptionRow): NewsletterSubscriptionRecord {
  return {
    id: row.id,
    request: toSubscriptionRequest(row),
    retentionHeld: row.retentionHeld ?? false,
    ...(isNewsletterPlacement(row.subscribePlacement) ? { placement: row.subscribePlacement } : {}),
    name: row.name,
    email: row.email,
    status: row.status,
    requestedAt: row.requestedAt,
    confirmedAt: row.confirmedAt,
    lastUnsubscribedAt: row.lastUnsubscribedAt,
    consentNoticeVersion: row.consentNoticeVersion,
    confirmationCredential: toCredential("confirmation", {
      tokenHash: row.confirmationTokenHash,
      nonce: row.confirmationNonce,
      issuedAt: row.confirmationIssuedAt,
      expiresAt: row.confirmationExpiresAt,
      deliveryRequestedAt: row.confirmationDeliveryRequestedAt,
    }),
    managementCredential: toCredential("management", {
      tokenHash: row.managementTokenHash,
      nonce: row.managementNonce,
      issuedAt: row.managementIssuedAt,
      expiresAt: row.managementExpiresAt,
      deliveryRequestedAt: row.managementDeliveryRequestedAt,
    }),
    createdAt: row.createdAt,
  };
}

/** 將 application aggregate 攤平成 Prisma create/update 的安全資料。 */
export function toNewsletterSubscriptionPersistenceData(record: NewsletterSubscriptionRecord) {
  return {
    requestId: record.request?.id ?? null,
    requestSource: record.request?.source ?? null,
    requestNoticeVersion: record.request?.noticeVersion ?? null,
    requestRetentionDays: record.request?.retentionDays ?? null,
    requestExpiresAt: record.request?.expiresAt ?? null,
    requestFirstAcceptedAt: record.request?.firstAcceptedAt ?? null,
    requestInitialDeliveryId: record.request?.initialDeliveryId ?? null,
    retentionHeld: record.retentionHeld ?? false,
    // 未帶位置的 record（改版前的資料）不改動欄位
    ...(record.placement === undefined ? {} : { subscribePlacement: record.placement }),
    name: record.name,
    email: record.email,
    status: record.status,
    requestedAt: record.requestedAt,
    confirmedAt: record.confirmedAt,
    lastUnsubscribedAt: record.lastUnsubscribedAt,
    consentNoticeVersion: record.consentNoticeVersion,
    confirmationTokenHash: record.confirmationCredential?.tokenHash ?? null,
    confirmationNonce: record.confirmationCredential?.nonce ?? null,
    confirmationIssuedAt: record.confirmationCredential?.issuedAt ?? null,
    confirmationExpiresAt: record.confirmationCredential?.expiresAt ?? null,
    confirmationDeliveryRequestedAt: record.confirmationCredential?.deliveryRequestedAt ?? null,
    managementTokenHash: record.managementCredential?.tokenHash ?? null,
    managementNonce: record.managementCredential?.nonce ?? null,
    managementIssuedAt: record.managementCredential?.issuedAt ?? null,
    managementExpiresAt: record.managementCredential?.expiresAt ?? null,
    managementDeliveryRequestedAt: record.managementCredential?.deliveryRequestedAt ?? null,
    createdAt: record.createdAt,
  };
}
