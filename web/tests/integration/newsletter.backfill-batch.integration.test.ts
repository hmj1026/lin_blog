import { newsletterSubscriptionRetentionRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-retention.repository.prisma";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { newsletterIntegrationStack } from "./helpers/newsletter";
import { createNewsletterBackfillPreview } from "@/modules/newsletter/application/backfill-preview";
import { createNewsletterAdministration } from "@/modules/newsletter/application/administration";
import { createNewsletterBackfillBatch } from "@/modules/newsletter/application/backfill-batch";
import { newsletterBackfillBatchRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/backfill-batch.repository.prisma";
import { newsletterBackfillRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/backfill.repository.prisma";
import { newsletterDeliveryRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/delivery.repository.prisma";
import { DEFERRED_NOTICE_VERSION } from "@/modules/newsletter/domain/request-policy";

const NOW = new Date("2026-09-05T12:00:00Z");

describe("Manual backfill batches", () => {
  let prisma: PrismaClient;
  beforeAll(() => { prisma = createTestPrismaClient(); });
  beforeEach(async () => truncateAll(prisma));
  afterAll(async () => prisma.$disconnect());

  /** 真實測試信經同一 worker 接受，補寄只納入 server 預覽的輪次。 */
  async function setup(count = 3) {
    let clock = NOW;
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    const stack = newsletterIntegrationStack({ testRecipient: "admin@example.test" });
    const admin = createNewsletterAdministration({ repo: newsletterDeliveryRepositoryPrisma, now: () => clock, createId: randomUUID,
      getConfiguration: async () => ({ emailEnabled: true, missingKeys: [], fingerprint: "controlled-configuration" }),
    });
    await admin.requestTest();
    await stack.worker.run();
    await prisma.newsletterSubscription.createMany({ data: Array.from({ length: count }, (_, i) => ({ id: `deferred-${i}`, email: `deferred-${i}@example.test`, requestedAt: NOW,
      requestId: `round-${i}`, requestSource: "DEFERRED", requestNoticeVersion: DEFERRED_NOTICE_VERSION, requestRetentionDays: 180,
      requestExpiresAt: new Date(NOW.getTime() + 180 * 86_400_000),
    })) });
    const previews = createNewsletterBackfillPreview({ repo: newsletterBackfillRepositoryPrisma, now: () => clock, createId: randomUUID, getReadiness: admin.getStatus });
    const batches = createNewsletterBackfillBatch({ repo: newsletterBackfillBatchRepositoryPrisma, now: () => clock, createId: randomUUID, authorize: admin.authorizeBatch });
    return { stack, previews, batches, admin, setNow(date: Date) { clock = date; stack.setNow(date); } };
  }

  it("enforces the independent backfill limit and overlapping Cron leases", async () => {
    const { batches, previews, stack } = await setup(4);
    await prisma.siteSetting.update({ where: { key: "default" }, data: { newsletterBackfillDailyLimit: 2 } });
    const batch = await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    await Promise.all([stack.worker.run(), stack.worker.run()]);
    expect((await batches.get(batch.id)).counts).toMatchObject({ ACCEPTED: 2, QUEUED: 2 });
    expect(new Set(stack.messages.map(x => x.key)).size).toBe(3);
  });

  it("starts and resumes a list spanning many pages within one transaction", async () => {
    const { batches, previews } = await setup(3_001);
    const batch = await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    expect(batch).toMatchObject({ included: 3_001, skipped: 0 });
    const jobs = await prisma.newsletterDeliveryJob.findMany({ where: { batchId: batch.id }, include: { subscription: true } });
    expect(new Set(jobs.map(job => job.subscriptionId)).size).toBe(3_001);
    expect(jobs.every(job => job.subscription?.requestInitialDeliveryId === job.id && job.requestId === job.subscription.requestId)).toBe(true);

    await batches.control({ id: batch.id, action: "pause", actorId: "admin" });
    const [expired, uncertain] = jobs;
    await prisma.newsletterDeliveryJob.update({ where: { id: uncertain.id }, data: { status: "UNKNOWN", uncertain: true } });
    await prisma.newsletterSubscription.updateMany({ where: { id: { in: [expired.subscriptionId!, uncertain.subscriptionId!] } }, data: { status: "UNSUBSCRIBED" } });
    const resumed = await batches.control({ id: batch.id, action: "resume", actorId: "admin" });
    expect(resumed.counts).toMatchObject({ QUEUED: 2_999, EXPIRED: 1, UNKNOWN: 1 });
  }, 60_000);

  it("retains an active snapshot beyond preview expiry and collection shutdown", async () => {
    const { batches, previews, stack, setNow } = await setup();
    const batch = await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    setNow(new Date(NOW.getTime() + 2 * 86_400_000));
    await prisma.siteSetting.update({ where: { key: "default" }, data: { showNewsletter: false } });
    expect(await previews.purgeExpired()).toBe(0);
    await stack.worker.run();
    expect((await batches.get(batch.id)).counts.ACCEPTED).toBe(3);
  });

  it("pauses on configuration change and resumes only after testing the new configuration", async () => {
    const { batches, previews } = await setup();
    const batch = await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    const worker = newsletterIntegrationStack({ fingerprint: "changed", testRecipient: "admin@example.test" });
    await worker.worker.run();
    expect((await batches.get(batch.id)).pauseCode).toBe("CONFIGURATION_CHANGED");
    const admin = createNewsletterAdministration({ repo: newsletterDeliveryRepositoryPrisma, now: worker.getNow, createId: randomUUID,
      getConfiguration: async () => ({ emailEnabled: true, missingKeys: [], fingerprint: "changed" }),
    });
    const changed = createNewsletterBackfillBatch({ repo: newsletterBackfillBatchRepositoryPrisma, now: worker.getNow, createId: randomUUID, authorize: admin.authorizeBatch });
    await expect(changed.control({ id: batch.id, action: "resume", actorId: "admin" })).rejects.toThrow();
    await admin.requestTest();
    await worker.worker.run();
    await changed.control({ id: batch.id, action: "resume", actorId: "admin" });
    await worker.worker.run();
    expect((await changed.get(batch.id)).counts.ACCEPTED).toBe(3);
  });

  it("cancels pending work while an already started provider request finishes", async () => {
    const { batches, previews } = await setup();
    const batch = await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    const worker = newsletterIntegrationStack({ send: async () => {
      await batches.control({ id: batch.id, action: "cancel", actorId: "admin" });
      return { status: "sent" };
    } });
    await worker.worker.run();
    expect((await batches.get(batch.id)).counts).toMatchObject({ ACCEPTED: 1, CANCELLED: 2 });
    expect(await prisma.newsletterSubscription.count({ where: { status: "PENDING" } })).toBe(3);
  });

  it("removes preview recipient references after the jobs take ownership of the fixed scope", async () => {
    const { batches, previews } = await setup();
    await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    expect(await prisma.newsletterBackfillPreviewMember.count()).toBe(0);
  });

  it("cancels safely when cleanup owns the second job before the first update", async () => {
    const { batches, previews } = await setup(2);
    const batch = await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    const jobs = await prisma.newsletterDeliveryJob.findMany({ where: { batchId: batch.id }, orderBy: { id: "asc" } });
    await prisma.newsletterDeliveryJob.update({ where: { id: jobs[1].id }, data: { status: "UNKNOWN", uncertain: true } });
    let cancel: Promise<unknown> | undefined;
    const cleanup = await prisma.$transaction(async tx => {
      const [{ pid }] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
      await tx.$queryRaw`SELECT "id" FROM "NewsletterDeliveryJob" WHERE "id" = ${jobs[1].id} FOR UPDATE`;
      cancel = batches.control({ id: batch.id, action: "cancel", actorId: "admin" }).catch(error => error);
      let blocked = false;
      for (let i = 0; i < 200; i++) {
        const [row] = await tx.$queryRaw<Array<{ blocked: boolean }>>`SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE ${pid} = ANY(pg_blocking_pids(pid))) AS blocked`;
        if (row.blocked) { blocked = true; break; }
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      if (!blocked) throw new Error("Cancellation never reached the controlled lock barrier");
      await tx.newsletterDeliveryJob.delete({ where: { id: jobs[1].id } });
      return "cleaned";
    }, { timeout: 10_000 }).catch(error => error);
    const result = await cancel;
    expect(cleanup).toBe("cleaned");
    expect(result).toMatchObject({ status: "CANCELLED" });
    expect((await batches.get(batch.id)).counts).toMatchObject({ CANCELLED: 1, UNKNOWN: 1 });
  });

  it("keeps aggregate totals when pause, pending retention and metadata cleanup overlap", async () => {
    const { batches, previews, setNow } = await setup();
    const batch = await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    const job = await prisma.newsletterDeliveryJob.findFirstOrThrow({ where: { batchId: batch.id } });
    await prisma.newsletterDeliveryJob.update({ where: { id: job.id }, data: { status: "FAILED", completedAt: NOW, nextAttemptAt: null } });
    const later = new Date(NOW.getTime() + 181 * 86_400_000);
    setNow(later);
    await Promise.all([
      batches.control({ id: batch.id, action: "pause", actorId: "admin" }),
      newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending({ now: later, take: 500 }),
      newsletterDeliveryRepositoryPrisma.purgeDeliveryMetadata({ now: later, take: 500 }),
    ]);
    expect((await batches.get(batch.id)).counts).toMatchObject({ FAILED: 1, EXPIRED: 2 });
    expect(await prisma.newsletterSubscription.count()).toBe(0);
  });

  it("withdraws an unsent claim if the 24-hour remaining-time boundary passes before HTTP", async () => {
    const { batches, previews } = await setup(1);
    await prisma.newsletterSubscription.update({ where: { id: "deferred-0" }, data: { requestExpiresAt: new Date(NOW.getTime() + 86_400_000 + 2_000) } });
    const batch = await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    const stack = newsletterIntegrationStack({ repo: { ...newsletterDeliveryRepositoryPrisma, async startNext(input) {
      const claim = await newsletterDeliveryRepositoryPrisma.startNext(input);
      if (claim.kind === "ready") stack.setNow(new Date(NOW.getTime() + 2_001));
      return claim;
    } } });
    await stack.worker.run();
    expect(stack.messages).toHaveLength(0);
    expect((await batches.get(batch.id)).counts.ACCEPTED).toBe(0);
    expect(await prisma.newsletterSubscription.findUnique({ where: { id: "deferred-0" } })).toMatchObject({ confirmationTokenHash: null });
  });

  it("starts a fixed snapshot once under concurrent starts and a reader request", async () => {
    const { batches, previews, stack } = await setup();
    const preview = await previews.create();
    const input = { previewId: preview.id, actorId: "admin" };
    const [first, second] = await Promise.all([batches.start(input), batches.start(input), stack.useCases.subscribe({ email: "deferred-0@example.test", captchaToken: "ok", sourceKey: "reader" })]);
    expect(first.id).toBe(second.id);
    expect(await prisma.newsletterBackfillBatch.count()).toBe(1);
    expect(await prisma.newsletterDeliveryJob.count({ where: { purpose: "confirmation" } })).toBe(3);
    expect(await prisma.newsletterSubscription.count({ where: { confirmationTokenHash: { not: null } } })).toBe(0);
  });

  it("respects two remaining daily slots, prioritizes online mail, and continues tomorrow", async () => {
    const { batches, previews, stack, setNow } = await setup();
    await prisma.siteSetting.update({ where: { key: "default" }, data: { newsletterDailyLimit: 3, newsletterBackfillDailyLimit: 2 } });
    const batch = await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    await stack.useCases.subscribe({ email: "online@example.test", captchaToken: "ok", sourceKey: "online" });
    await stack.worker.run();
    expect(stack.messages[1].message.to).toBe("online@example.test");
    expect(stack.messages).toHaveLength(3);
    expect((await batches.get(batch.id)).counts).toMatchObject({ ACCEPTED: 1, QUEUED: 2 });
    setNow(new Date(NOW.getTime() + 86_400_000));
    await stack.worker.run();
    expect((await batches.get(batch.id)).counts).toMatchObject({ ACCEPTED: 3, QUEUED: 0 });
  });

  it("pauses without changing subscribers and requires new evidence only on resume", async () => {
    const { batches, previews, stack, setNow } = await setup();
    const batch = await batches.start({ previewId: (await previews.create()).id, actorId: "admin" });
    await batches.control({ id: batch.id, action: "pause", actorId: "admin" });
    await stack.worker.run();
    expect(stack.messages).toHaveLength(1);
    expect(await prisma.newsletterSubscription.count({ where: { status: "PENDING" } })).toBe(3);
    setNow(new Date(NOW.getTime() + 86_400_000));
    await expect(batches.control({ id: batch.id, action: "resume", actorId: "admin" })).rejects.toThrow();
    await batches.control({ id: batch.id, action: "cancel", actorId: "admin" });
    expect((await batches.get(batch.id)).counts.CANCELLED).toBe(3);
  });

  it("rechecks changed rounds and preserves aggregate progress after subscriber deletion", async () => {
    const { batches, previews, stack } = await setup();
    const preview = await previews.create();
    await prisma.newsletterSubscription.update({ where: { id: "deferred-0" }, data: { status: "UNSUBSCRIBED" } });
    const batch = await batches.start({ previewId: preview.id, actorId: "admin" });
    expect(batch.included).toBe(2);
    expect(batch.skipped).toBe(1);
    await prisma.newsletterSubscription.update({ where: { id: "deferred-1" }, data: { requestExpiresAt: new Date(NOW.getTime() + 3_600_000) } });
    await stack.worker.run();
    await prisma.newsletterSubscription.deleteMany();
    expect((await batches.get(batch.id)).counts).toMatchObject({ ACCEPTED: 1, EXPIRED: 1 });
    expect(await prisma.newsletterBackfillPreviewMember.count()).toBe(0);
  });
});
