import { describe, expect, it } from "vitest";
import {
  toNewsletterSubscriptionPersistenceData,
  toNewsletterSubscriptionRecord,
} from "@/modules/newsletter/infrastructure/prisma/mappers";

const REQUESTED_AT = new Date("2026-09-05T00:00:00.000Z");
const CONFIRMED_AT = new Date("2026-09-05T01:00:00.000Z");
const EXPIRES_AT = new Date("2026-09-06T00:00:00.000Z");

/** 建立具完整生命週期欄位的 Prisma-like row。 */
function completeRow() {
  return {
    id: "subscription-1",
    name: "讀者",
    email: "reader@example.com",
    status: "CONFIRMED" as const,
    requestedAt: REQUESTED_AT,
    confirmedAt: CONFIRMED_AT,
    lastUnsubscribedAt: null,
    consentNoticeVersion: "2026-09-05-v1",
    confirmationTokenHash: "confirmation-hash",
    confirmationNonce: "confirmation-nonce",
    confirmationIssuedAt: REQUESTED_AT,
    confirmationExpiresAt: EXPIRES_AT,
    confirmationDeliveryRequestedAt: REQUESTED_AT,
    managementTokenHash: null,
    managementNonce: null,
    managementIssuedAt: null,
    managementExpiresAt: null,
    managementDeliveryRequestedAt: null,
    createdAt: REQUESTED_AT,
  };
}

describe("Newsletter Prisma mappers", () => {
  it("maps lifecycle and complete confirmation credential metadata", () => {
    expect(toNewsletterSubscriptionRecord(completeRow())).toEqual({
      request: null,
      id: "subscription-1",
      name: "讀者",
      email: "reader@example.com",
      status: "CONFIRMED",
      requestedAt: REQUESTED_AT,
      confirmedAt: CONFIRMED_AT,
      lastUnsubscribedAt: null,
      consentNoticeVersion: "2026-09-05-v1",
      confirmationCredential: {
        tokenHash: "confirmation-hash",
        nonce: "confirmation-nonce",
        issuedAt: REQUESTED_AT,
        expiresAt: EXPIRES_AT,
        deliveryRequestedAt: REQUESTED_AT,
      },
      managementCredential: null,
      retentionHeld: false,
      createdAt: REQUESTED_AT,
    });
  });

  it("fails fast instead of constructing a partial credential", () => {
    expect(() =>
      toNewsletterSubscriptionRecord({ ...completeRow(), confirmationExpiresAt: null })
    ).toThrow(/confirmation credential metadata/i);
  });

  it("flattens the application aggregate without persisting opaque tokens", () => {
    const record = toNewsletterSubscriptionRecord(completeRow());

    expect(toNewsletterSubscriptionPersistenceData(record)).toEqual({
      requestId: null, requestSource: null, requestNoticeVersion: null,
      requestRetentionDays: null, requestExpiresAt: null, requestFirstAcceptedAt: null, requestInitialDeliveryId: null,
      name: "讀者",
      email: "reader@example.com",
      status: "CONFIRMED",
      requestedAt: REQUESTED_AT,
      confirmedAt: CONFIRMED_AT,
      lastUnsubscribedAt: null,
      consentNoticeVersion: "2026-09-05-v1",
      confirmationTokenHash: "confirmation-hash",
      confirmationNonce: "confirmation-nonce",
      confirmationIssuedAt: REQUESTED_AT,
      confirmationExpiresAt: EXPIRES_AT,
      confirmationDeliveryRequestedAt: REQUESTED_AT,
      managementTokenHash: null,
      managementNonce: null,
      managementIssuedAt: null,
      managementExpiresAt: null,
      managementDeliveryRequestedAt: null,
      retentionHeld: false,
      createdAt: REQUESTED_AT,
    });
  });
});
