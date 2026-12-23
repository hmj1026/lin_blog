import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

const transactionClient = {
  newsletterDeliveryJob: { count: vi.fn(async () => 0) },
  newsletterSubscription: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  $executeRaw: vi.fn(),
  $queryRaw: vi.fn(),
};

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: vi.fn(async (work: (tx: typeof transactionClient) => unknown) => work(transactionClient)),
  },
}));

import { newsletterSubscriptionWriteRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-write.repository.prisma";

const NOW = new Date("2026-09-05T02:00:00.000Z");

/** 建立沒有 credential 的 NewsletterSubscription 資料列。 */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "subscription-1",
    name: null,
    email: "reader@example.com",
    status: "PENDING",
    requestedAt: NOW,
    confirmedAt: null,
    lastUnsubscribedAt: null,
    consentNoticeVersion: "2026-09-05-v1",
    confirmationTokenHash: null,
    confirmationNonce: null,
    confirmationIssuedAt: null,
    confirmationExpiresAt: null,
    confirmationDeliveryRequestedAt: null,
    managementTokenHash: null,
    managementNonce: null,
    managementIssuedAt: null,
    managementExpiresAt: null,
    managementDeliveryRequestedAt: null,
    createdAt: NOW,
    ...overrides,
  };
}

describe("newsletterSubscriptionWriteRepositoryPrisma", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    transactionClient.$queryRaw.mockResolvedValue([]);
  });

  it("serializes one normalized email before reading and creating its aggregate", async () => {
    transactionClient.newsletterSubscription.findUnique.mockResolvedValue(null);
    transactionClient.newsletterSubscription.create.mockResolvedValue(row());

    const result = await newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
      email: "reader@example.com",
      createId: "subscription-1",
      mutate: () => ({
        record: {
          id: "subscription-1",
          name: null,
          email: "reader@example.com",
          status: "PENDING",
          requestedAt: NOW,
          confirmedAt: null,
          lastUnsubscribedAt: null,
          consentNoticeVersion: "2026-09-05-v1",
          confirmationCredential: null,
          managementCredential: null,
          createdAt: NOW,
        },
        result: "created",
      }),
    });

    expect(result).toBe("created");
    const raw = transactionClient.$executeRaw;
    const sql = (raw.mock.calls[0][0] as readonly string[]).join("?");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(raw.mock.invocationCallOrder[0]).toBeLessThan(
      transactionClient.$queryRaw.mock.invocationCallOrder[0]
    );
    expect(transactionClient.newsletterSubscription.findUnique).not.toHaveBeenCalled();
    expect(transactionClient.newsletterSubscription.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ id: "subscription-1", status: "PENDING" }) })
    );
  });

  it("locks and updates an existing aggregate from the mutation callback", async () => {
    transactionClient.$queryRaw.mockResolvedValue([{ id: "subscription-1" }]);
    transactionClient.newsletterSubscription.findUnique.mockResolvedValue(row());
    transactionClient.newsletterSubscription.update.mockResolvedValue(row({ status: "CONFIRMED", confirmedAt: NOW }));

    const result = await newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
      email: "reader@example.com",
      createId: "unused",
      mutate: (existing) => ({
        record: { ...existing!, status: "CONFIRMED", confirmedAt: NOW },
        result: "updated",
      }),
    });

    expect(result).toBe("updated");
    const rowLockSql = (transactionClient.$queryRaw.mock.calls[0][0] as readonly string[]).join("?");
    expect(rowLockSql).toContain('WHERE "email" =');
    expect(rowLockSql).toContain("FOR UPDATE");
    expect(transactionClient.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      transactionClient.newsletterSubscription.findUnique.mock.invocationCallOrder[0]
    );
    expect(transactionClient.newsletterSubscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "subscription-1" },
        data: expect.objectContaining({ status: "CONFIRMED", confirmedAt: NOW }),
      })
    );
  });

  it("does not invoke the callback when an existing-email transaction has no row", async () => {
    transactionClient.newsletterSubscription.findUnique.mockResolvedValue(null);
    const mutate = vi.fn();

    await expect(
      newsletterSubscriptionWriteRepositoryPrisma.transactExistingByEmail({
        email: "missing@example.com",
        mutate,
      })
    ).resolves.toBeNull();

    expect(mutate).not.toHaveBeenCalled();
    expect(transactionClient.newsletterSubscription.update).not.toHaveBeenCalled();
  });

  it("locks a credential match and updates the same row atomically", async () => {
    transactionClient.$queryRaw.mockResolvedValue([{ id: "subscription-1" }]);
    transactionClient.newsletterSubscription.findUnique.mockResolvedValue(
      row({
        confirmationTokenHash: "token-hash",
        confirmationNonce: "nonce",
        confirmationIssuedAt: NOW,
        confirmationExpiresAt: new Date(NOW.getTime() + 60_000),
        confirmationDeliveryRequestedAt: NOW,
      })
    );
    transactionClient.newsletterSubscription.update.mockResolvedValue(row({ status: "CONFIRMED" }));

    const result = await newsletterSubscriptionWriteRepositoryPrisma.transactByCredential({
      purpose: "confirmation",
      tokenHash: "token-hash",
      mutate: (existing) => ({
        record: { ...existing, status: "CONFIRMED", confirmedAt: NOW },
        result: "confirmed",
      }),
    });

    expect(result).toBe("confirmed");
    const sql = (transactionClient.$queryRaw.mock.calls[0][0] as readonly string[]).join("?");
    expect(sql).toContain('"confirmationTokenHash"');
    expect(transactionClient.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      transactionClient.newsletterSubscription.update.mock.invocationCallOrder[0]
    );
  });

  it("returns null without mutation when a credential hash does not exist", async () => {
    transactionClient.$queryRaw.mockResolvedValue([]);
    const mutate = vi.fn();

    await expect(
      newsletterSubscriptionWriteRepositoryPrisma.transactByCredential({
        purpose: "management",
        tokenHash: "unknown",
        mutate,
      })
    ).resolves.toBeNull();

    expect(mutate).not.toHaveBeenCalled();
    expect(transactionClient.newsletterSubscription.update).not.toHaveBeenCalled();
  });

  it("propagates unexpected transaction failures", async () => {
    (prisma.$transaction as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("database unavailable"));

    await expect(
      newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
        email: "reader@example.com",
        createId: "subscription-1",
        mutate: () => {
          throw new Error("must not run");
        },
      })
    ).rejects.toThrow("database unavailable");
  });
});
