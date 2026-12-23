import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll, waitUntilBlocked } from "./helpers/db";
import type { NewsletterCredential, NewsletterSubscriptionRecord } from "@/modules/newsletter/application/ports";
import { newsletterSubscriptionWriteRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-write.repository.prisma";

const NOW = new Date("2026-09-05T12:00:00.000Z");

/** 建立 integration test 使用的 PENDING aggregate。 */
function pending(id: string, email: string, credential: NewsletterCredential | null = null): NewsletterSubscriptionRecord {
  return {
    id,
    name: null,
    email,
    status: "PENDING",
    requestedAt: NOW,
    confirmedAt: null,
    lastUnsubscribedAt: null,
    consentNoticeVersion: "2026-09-05-v1",
    confirmationCredential: credential,
    managementCredential: null,
    createdAt: NOW,
  };
}

/** 建立不含 token 明文的測試 credential metadata。 */
function credential(tokenHash: string): NewsletterCredential {
  return {
    tokenHash,
    nonce: `nonce-${tokenHash}`,
    issuedAt: NOW,
    expiresAt: new Date(NOW.getTime() + 60_000),
    deliveryRequestedAt: NOW,
  };
}

describe("newsletterSubscriptionWriteRepositoryPrisma", () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrismaClient();
  });
  afterAll(async () => prisma.$disconnect());
  beforeEach(async () => truncateAll(prisma));

  it("round-trips the deferred consent and deadline through the transaction boundary", async () => {
    const request = {
      id: "request-one", source: "DEFERRED" as const,
      noticeVersion: "2026-09-05-deferred-v1", retentionDays: 180,
      expiresAt: new Date("2027-03-04T12:00:00Z"), firstAcceptedAt: null, initialDeliveryId: "initial-job-evidence",
    };
    await newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
      email: "deferred@example.test", createId: "deferred",
      mutate: () => ({ record: { ...pending("deferred", "deferred@example.test"), request }, result: null }),
    });
    const saved = await newsletterSubscriptionWriteRepositoryPrisma.transactExistingByEmail({
      email: "deferred@example.test",
      mutate: (existing) => ({ record: existing, result: existing.request }),
    });
    expect(saved).toEqual(request);
  });

  it("creates a complete Email-only pending aggregate", async () => {
    const result = await newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
      email: "reader@example.com",
      createId: "subscription-one",
      mutate: (existing) => ({ record: existing ?? pending("subscription-one", "reader@example.com"), result: "ok" }),
    });

    expect(result).toBe("ok");
    await expect(prisma.newsletterSubscription.findUnique({ where: { email: "reader@example.com" } })).resolves.toMatchObject({
      name: null,
      status: "PENDING",
      requestedAt: NOW,
      confirmedAt: null,
    });
  });

  it("serializes concurrent requests for one normalized Email into one aggregate", async () => {
    const mutate = (id: string) =>
      newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
        email: "same@example.com",
        createId: id,
        mutate: (existing) => ({ record: existing ?? pending(id, "same@example.com"), result: "accepted" }),
      });

    // 暫時擋住新增，讓兩個請求必定重疊
    let requests: Promise<string[]> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE "Subscriber" IN SHARE MODE`;
      requests = Promise.all([mutate("first"), mutate("second")]);
      await waitUntilBlocked(tx, 2);
    });

    await expect(requests).resolves.toEqual(["accepted", "accepted"]);
    await expect(prisma.newsletterSubscription.count({ where: { email: "same@example.com" } })).resolves.toBe(1);
  });

  it("does not create or change anything when an existing-Email transaction finds no row", async () => {
    await expect(
      newsletterSubscriptionWriteRepositoryPrisma.transactExistingByEmail({
        email: "missing@example.com",
        mutate: (existing) => ({ record: existing, result: "must-not-run" }),
      })
    ).resolves.toBeNull();
    await expect(prisma.newsletterSubscription.count()).resolves.toBe(0);
  });

  it("waits for an uncommitted confirmation instead of overwriting it with stale state", async () => {
    await prisma.newsletterSubscription.create({ data: { id: "racing", email: "racing@example.com" } });
    let seenStatus: string | undefined;
    let write: Promise<unknown> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.newsletterSubscription.update({ where: { id: "racing" }, data: { status: "CONFIRMED", confirmedAt: NOW } });
      write = newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
        email: "racing@example.com",
        createId: "unused",
        mutate: (existing) => {
          seenStatus = existing?.status;
          return { record: existing!, result: null };
        },
      });
      await waitUntilBlocked(tx);
    });
    await write;

    expect(seenStatus).toBe("CONFIRMED");
    await expect(prisma.newsletterSubscription.findUnique({ where: { id: "racing" } })).resolves.toMatchObject({ status: "CONFIRMED" });
  });

  it("serializes concurrent use of one confirmation hash and transitions only once", async () => {
    const confirmation = credential("confirmation-hash");
    await newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
      email: "confirm@example.com",
      createId: "subscription-confirm",
      mutate: () => ({
        record: pending("subscription-confirm", "confirm@example.com", confirmation),
        result: null,
      }),
    });

    let transitionCount = 0;
    const confirm = () =>
      newsletterSubscriptionWriteRepositoryPrisma.transactByCredential({
        purpose: "confirmation",
        tokenHash: confirmation.tokenHash,
        mutate: (existing) => {
          if (existing.status !== "PENDING") return { record: existing, result: "confirmed" };
          transitionCount += 1;
          return {
            record: { ...existing, status: "CONFIRMED" as const, confirmedAt: NOW },
            result: "confirmed",
          };
        },
      });

    let confirmations: Promise<string[]> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Subscriber" WHERE "id" = 'subscription-confirm' FOR UPDATE`;
      confirmations = Promise.all([confirm(), confirm()]).then((results) => results.map(String));
      await waitUntilBlocked(tx, 2);
    });

    await expect(confirmations).resolves.toEqual(["confirmed", "confirmed"]);
    expect(transitionCount).toBe(1);
    await expect(prisma.newsletterSubscription.findUnique({ where: { id: "subscription-confirm" } })).resolves.toMatchObject({
      status: "CONFIRMED",
      confirmedAt: NOW,
    });
  });

  it("rejects an old credential hash after atomic rotation", async () => {
    const oldCredential = credential("old-hash");
    const newCredential = credential("new-hash");
    await newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
      email: "rotate@example.com",
      createId: "subscription-rotate",
      mutate: () => ({
        record: pending("subscription-rotate", "rotate@example.com", oldCredential),
        result: null,
      }),
    });
    await newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
      email: "rotate@example.com",
      createId: "unused",
      mutate: (existing) => ({
        record: { ...existing!, confirmationCredential: newCredential },
        result: null,
      }),
    });

    await expect(
      newsletterSubscriptionWriteRepositoryPrisma.transactByCredential({
        purpose: "confirmation",
        tokenHash: oldCredential.tokenHash,
        mutate: (existing) => ({ record: existing, result: "must-not-run" }),
      })
    ).resolves.toBeNull();
  });

  it("rejects an old management hash after a newer management credential replaces it", async () => {
    const oldCredential = credential("old-management-hash");
    const newCredential = credential("new-management-hash");
    await newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
      email: "manage-rotate@example.com",
      createId: "subscription-manage-rotate",
      mutate: () => ({
        record: {
          ...pending("subscription-manage-rotate", "manage-rotate@example.com"),
          status: "CONFIRMED" as const,
          confirmedAt: NOW,
          managementCredential: oldCredential,
        },
        result: null,
      }),
    });
    await newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
      email: "manage-rotate@example.com",
      createId: "unused",
      mutate: (existing) => ({
        record: { ...existing!, managementCredential: newCredential },
        result: null,
      }),
    });

    await expect(
      newsletterSubscriptionWriteRepositoryPrisma.transactByCredential({
        purpose: "management",
        tokenHash: oldCredential.tokenHash,
        mutate: (existing) => ({ record: existing, result: "must-not-run" }),
      })
    ).resolves.toBeNull();
  });
});
