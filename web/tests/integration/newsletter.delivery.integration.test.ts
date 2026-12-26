import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { createNewsletterUseCases } from "@/modules/newsletter/application/use-cases";
import { newsletterSubscriptionWriteRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-write.repository.prisma";
import { createNewsletterCredentialService } from "@/modules/newsletter/infrastructure/credentials/newsletter-credential";
import { createNewsletterDispatcher } from "@/modules/newsletter/application/dispatch";
import { newsletterDeliveryRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/delivery.repository.prisma";
import { createHash } from "node:crypto";
import { newsletterIntegrationStack } from "./helpers/newsletter";
import { newsletterSubscriptionRetentionRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-retention.repository.prisma";
import { siteSettingsUseCases } from "@/modules/site-settings";

const NOW = new Date("2026-09-05T12:00:00Z");

const deliveryBusy = vi.hoisted(() => ({ notify: () => {} }));
vi.mock("@/modules/newsletter/infrastructure/prisma/delivery-locks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/newsletter/infrastructure/prisma/delivery-locks")>();
  return {
    ...actual,
    assertNoActiveDelivery: (...args: Parameters<typeof actual.assertNoActiveDelivery>) =>
      actual.assertNoActiveDelivery(...args).catch((error: unknown) => { deliveryBusy.notify(); throw error; }),
  };
});

/** 等到操作確實因信件寄送中而被擋下；沒有被擋下時，操作會先完成而使後續斷言失敗。 */
function blockedByDelivery(start: () => Promise<unknown>) {
  const blocked = new Promise<void>((resolve) => { deliveryBusy.notify = resolve; });
  const operation = start();
  return { operation, settled: Promise.race([blocked, operation]) };
}

/** 真實交易邊界，外部驗證與 clock 可控。 */
function acquisition() {
  return createNewsletterUseCases({
    writeRepo: newsletterSubscriptionWriteRepositoryPrisma,
    credentialService: createNewsletterCredentialService({ secret: "test-secret-with-at-least-32-characters", now: () => NOW }),
    captchaVerifier: { verify: async () => ({ ok: true }) }, rateLimiter: { check: async () => ({ allowed: true }) },
    getAcquisitionConfig: async () => ({ delivery: { siteUrl: "https://example.test", privacyEmail: "privacy@example.test" } }),
    now: () => NOW, createId: randomUUID,
  });
}

/** 建立 provider 回報 UNKNOWN 的延後確認申請，保留可控制的 30 天到期時間。 */
async function deferredUnknownScenario(prisma: PrismaClient) {
  const deadline = new Date(NOW.getTime() + 30 * 86_400_000);
  await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
  await prisma.newsletterSubscription.create({ data: {
    id: "deferred-unknown", email: "deferred-unknown@example.test", requestedAt: NOW,
    requestId: "deferred-unknown-round", requestSource: "DEFERRED", requestNoticeVersion: "2026-09-05-deferred-v1",
    requestRetentionDays: 180, requestExpiresAt: new Date(NOW.getTime() + 180 * 86_400_000),
  } });
  await prisma.newsletterDeliveryJob.create({ data: {
    id: "deferred-unknown-job", subscriptionId: "deferred-unknown", requestId: "deferred-unknown-round",
    purpose: "confirmation", idempotencyKey: "deferred-unknown-job", nextAttemptAt: NOW,
  } });
  const stack = newsletterIntegrationStack({ send: async () => ({ status: "unknown" as const, code: "TRANSPORT_ERROR" as const }) });
  return { deadline, stack, result: await stack.worker.run() };
}

describe("Persistent Newsletter delivery", () => {
  let prisma: PrismaClient;
  beforeAll(() => { prisma = createTestPrismaClient(); });
  beforeEach(async () => truncateAll(prisma));
  afterEach(() => vi.useRealTimers());
  afterAll(async () => prisma.$disconnect());

  it("honors a changed local daily budget without resetting existing usage", async () => {
    await siteSettingsUseCases.updateNewsletterSettings({ newsletterEmailEnabled: true, newsletterDailyLimit: 2, newsletterBackfillDailyLimit: 1 });
    const stack = newsletterIntegrationStack();
    for (let i = 0; i < 3; i++) await stack.useCases.subscribe({ email: `custom-budget-${i}@example.test`, sourceKey: "source", captchaToken: "ok" });
    expect((await stack.worker.run()).accepted).toBe(2);
    await siteSettingsUseCases.updateNewsletterSettings({ newsletterDailyLimit: 3 });
    expect((await stack.worker.run()).accepted).toBe(1);
  });

  it("does not report email disabled until an already authorized send has finished", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    let notifyStarted!: () => void;
    let resume!: () => void;
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    const paused = new Promise<void>((resolve) => { resume = resolve; });
    const stack = newsletterIntegrationStack({ repo: { ...newsletterDeliveryRepositoryPrisma, startNext: async (input) => {
      const result = await newsletterDeliveryRepositoryPrisma.startNext(input);
      if (result.kind === "ready") { notifyStarted(); await paused; }
      return result;
    } } });
    await stack.useCases.subscribe({ email: "disable-race@example.test", sourceKey: "source", captchaToken: "ok" });
    const run = stack.worker.run();
    await started;
    let disabled = false;
    const { operation: disabling, settled } = blockedByDelivery(() =>
      siteSettingsUseCases.updateNewsletterSettings({ newsletterEmailEnabled: false }).then(() => { disabled = true; }));
    try {
      await settled;
      expect(disabled).toBe(false);
      expect(await prisma.siteSetting.findUnique({ where: { key: "default" } })).toMatchObject({ newsletterEmailEnabled: true });
    } finally { resume(); await Promise.allSettled([run, disabling]); vi.useRealTimers(); }
    expect(disabled).toBe(true);
    expect(stack.messages).toHaveLength(1);
    expect((await stack.worker.run()).attempts).toBe(0);
  });

  it("orders a valid unsubscribe after an already authorized management send", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    const issued = createNewsletterCredentialService({ secret: "integration-secret-with-at-least-32-characters", now: () => new Date(NOW.getTime() - 660_000) }).issue({ purpose: "management", subscriptionId: "cancel-race" });
    await prisma.newsletterSubscription.create({ data: { id: "cancel-race", email: "cancel-race@example.test", status: "CONFIRMED", confirmedAt: NOW, requestedAt: NOW,
      managementTokenHash: issued.credential.tokenHash, managementNonce: issued.credential.nonce, managementIssuedAt: issued.credential.issuedAt,
      managementExpiresAt: issued.credential.expiresAt, managementDeliveryRequestedAt: issued.credential.deliveryRequestedAt,
    } });
    let notifyStarted!: () => void;
    let resume!: () => void;
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    const paused = new Promise<void>((resolve) => { resume = resolve; });
    const stack = newsletterIntegrationStack({ repo: { ...newsletterDeliveryRepositoryPrisma, startNext: async (input) => {
      const result = await newsletterDeliveryRepositoryPrisma.startNext(input);
      if (result.kind === "ready") { notifyStarted(); await paused; }
      return result;
    } } });
    await stack.useCases.requestManagement({ email: "cancel-race@example.test", sourceKey: "source", captchaToken: "ok" });
    const run = stack.worker.run();
    await started;
    let cancelled = false;
    const { operation: cancelling, settled } = blockedByDelivery(() =>
      stack.useCases.unsubscribe({ token: issued.token }).then(() => { cancelled = true; }));
    try {
      await settled;
      expect(cancelled).toBe(false);
    } finally { resume(); await Promise.allSettled([run, cancelling]); vi.useRealTimers(); }
    expect(cancelled).toBe(true);
    expect(await prisma.newsletterSubscription.findUnique({ where: { id: "cancel-race" } })).toMatchObject({ status: "UNSUBSCRIBED" });
  });

  it("does not restore an old management credential into a new round after lease expiry", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    let resume!: () => void;
    let notifyStarted!: () => void;
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    const paused = new Promise<void>((resolve) => { resume = resolve; });
    const issued = createNewsletterCredentialService({ secret: "integration-secret-with-at-least-32-characters", now: () => new Date(NOW.getTime() - 660_000) }).issue({ purpose: "management", subscriptionId: "new-round" });
    const stack = newsletterIntegrationStack({ repo: { ...newsletterDeliveryRepositoryPrisma, startNext: async (input) => {
      const result = await newsletterDeliveryRepositoryPrisma.startNext(input);
      if (result.kind === "ready") { notifyStarted(); await paused; }
      return result;
    } } });
    let run: Promise<unknown> | undefined;
    try {
      await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
      await prisma.newsletterSubscription.create({ data: { id: "new-round", email: "new-round@example.test", status: "CONFIRMED", confirmedAt: NOW, requestedAt: NOW,
        managementTokenHash: issued.credential.tokenHash, managementNonce: issued.credential.nonce, managementIssuedAt: issued.credential.issuedAt,
        managementExpiresAt: issued.credential.expiresAt, managementDeliveryRequestedAt: issued.credential.deliveryRequestedAt,
      } });
      const input = { email: "new-round@example.test", sourceKey: "source", captchaToken: "ok" };
      await stack.useCases.requestManagement(input);
      run = stack.worker.run();
      await started;
      const later = new Date(NOW.getTime() + 61_000);
      stack.setNow(later);
      vi.setSystemTime(later);
      await stack.useCases.unsubscribe({ token: issued.token });
      await stack.useCases.subscribe(input);
      resume();
      await run;
      expect(await prisma.newsletterSubscription.findUnique({ where: { id: "new-round" } })).toMatchObject({ status: "PENDING", managementTokenHash: null });
      expect(await prisma.newsletterDeliveryJob.findFirst({ where: { purpose: "management" } })).toMatchObject({ status: "CANCELLED", quotaReservedAt: null });
      expect(stack.messages).toHaveLength(0);
    } finally { resume(); await run; vi.useRealTimers(); }
  });

  it("keeps an unsent job queued and releases its reservation when DB work consumes the run budget", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    const stack = newsletterIntegrationStack({ repo: { ...newsletterDeliveryRepositoryPrisma,
      startNext: async (input) => {
        const result = await newsletterDeliveryRepositoryPrisma.startNext(input);
        stack.setNow(new Date(NOW.getTime() + 17_000));
        return result;
      },
    } });
    await stack.useCases.subscribe({ email: "db-budget@example.test", sourceKey: "source", captchaToken: "ok" });
    expect((await stack.worker.run()).attempts).toBe(0);
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ siteName: null, status: "QUEUED", attempts: 0, quotaReservedAt: null });
    expect(await prisma.newsletterQuotaPeriod.findUnique({ where: { id: "day:2026-09-05" } })).toMatchObject({ used: 0 });
    const resumed = newsletterIntegrationStack({ now: new Date(NOW.getTime() + 60_000), getSiteName: async () => "新站" });
    expect((await resumed.worker.run()).accepted).toBe(1);
    expect(resumed.messages[0].message.subject).toContain("新站");
  });

  it("建立必要寄送工作失敗時回滾訂閱申請", async () => {
    await expect(newsletterSubscriptionWriteRepositoryPrisma.transactByEmail({
      email: "rollback@example.test", createId: "rollback",
      mutate: () => ({ record: { id: "rollback", email: "rollback@example.test", name: null, status: "PENDING", requestedAt: NOW, createdAt: NOW,
        confirmedAt: null, lastUnsubscribedAt: null, consentNoticeVersion: "2026-09-05-v1", confirmationCredential: null, managementCredential: null },
        result: null, deliveryRequest: { purpose: "confirmation", requestedAt: new Date(NaN) },
      }),
    })).rejects.toThrow();
    expect(await prisma.newsletterSubscription.count()).toBe(0);
  });

  it("reserves only the last two available UTC slots across overlapping workers", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    await prisma.newsletterQuotaPeriod.createMany({ data: [
      { id: "day:2026-09-05", used: 78, expiresAt: new Date("2026-11-01") },
      { id: "month:2026-09", used: 2398, expiresAt: new Date("2026-11-01") },
    ] });
    const stack = newsletterIntegrationStack();
    await Promise.all([0, 1, 2].map((i) => stack.useCases.subscribe({ email: `quota-${i}@example.test`, sourceKey: "source", captchaToken: "ok" })));
    const runs = await Promise.allSettled([stack.worker.run(), stack.worker.run()]);
    expect(runs.every((run) => run.status === "fulfilled")).toBe(true);
    expect(runs.reduce((sum, run) => sum + (run.status === "fulfilled" ? run.value.accepted : 0), 0)).toBe(2);
    expect(await prisma.newsletterDeliveryJob.count({ where: { status: "QUEUED" } })).toBe(1);
    expect(stack.messages[1].at.getTime() - stack.messages[0].at.getTime()).toBeGreaterThanOrEqual(1000);
    stack.setNow(new Date("2026-09-06T00:00:00Z"));
    expect((await stack.worker.run()).blocked).toBe("MONTHLY_QUOTA");
    stack.setNow(new Date("2026-10-01T00:00:00Z"));
    expect((await stack.worker.run()).accepted).toBe(1);
  });

  it("keeps an accepted-but-unrecorded attempt unknown after lease expiry without a second call", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    const stack = newsletterIntegrationStack({ repo: {
      ...newsletterDeliveryRepositoryPrisma, finishAttempt: async () => { throw new Error("simulated crash after provider acceptance"); },
    } });
    await stack.useCases.subscribe({ email: "crash@example.test", sourceKey: "source", captchaToken: "ok" });
    await expect(stack.worker.run()).rejects.toThrow("simulated crash");
    const restarted = newsletterIntegrationStack({ now: new Date(NOW.getTime() + 61_000) });
    expect((await restarted.worker.run()).attempts).toBe(0);
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ status: "UNKNOWN", attempts: 1, quotaReservedAt: NOW });
    expect(await prisma.newsletterSubscription.findFirst()).toMatchObject({ status: "PENDING", requestFirstAcceptedAt: NOW });
    expect(await prisma.newsletterQuotaPeriod.findUnique({ where: { id: "day:2026-09-05" } })).toMatchObject({ used: 1 });
  });

  it("records the first possible acceptance once across overlapping workers", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    const stack = newsletterIntegrationStack({ send: async () => ({ status: "unknown" as const, code: "TRANSPORT_ERROR" as const }) });
    await stack.useCases.subscribe({ email: "overlap@example.test", sourceKey: "source", captchaToken: "ok" });

    const runs = await Promise.all([stack.worker.run(), stack.worker.run()]);

    expect(runs.reduce((count, run) => count + run.unknown, 0)).toBe(1);
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ status: "UNKNOWN", attempts: 1, acceptedAt: null, quotaReservedAt: NOW });
    expect(await prisma.newsletterSubscription.findFirst()).toMatchObject({ status: "PENDING", requestFirstAcceptedAt: NOW });
  });

  it("stops a dispatchable deferred confirmation exactly at the UNKNOWN 30-day deadline", async () => {
    const { deadline, stack, result } = await deferredUnknownScenario(prisma);
    expect(result.unknown).toBe(1);
    expect(await prisma.newsletterSubscription.findUnique({ where: { id: "deferred-unknown" } })).toMatchObject({
      requestFirstAcceptedAt: NOW,
      requestExpiresAt: deadline,
    });
    await prisma.newsletterDeliveryJob.update({ where: { id: "deferred-unknown-job" }, data: { nextAttemptAt: null } });
    await prisma.newsletterDeliveryJob.create({ data: {
      id: "deferred-unknown-deadline-job", subscriptionId: "deferred-unknown", requestId: "deferred-unknown-round",
      purpose: "confirmation", idempotencyKey: "deferred-unknown-deadline-job", nextAttemptAt: deadline,
    } });
    stack.setNow(deadline);
    expect((await stack.worker.run()).attempts).toBe(0);
    expect(stack.messages).toHaveLength(1);
    expect(await prisma.newsletterDeliveryJob.findUnique({ where: { id: "deferred-unknown-deadline-job" } })).toMatchObject({
      status: "EXPIRED",
      errorCode: "REQUEST_EXPIRED",
    });
  });

  it("purges a deferred request exactly 30 days after an UNKNOWN attempt", async () => {
    const { deadline, stack, result } = await deferredUnknownScenario(prisma);
    expect(result.unknown).toBe(1);
    expect(await prisma.newsletterSubscription.findUnique({ where: { id: "deferred-unknown" } })).toMatchObject({ requestExpiresAt: deadline });
    stack.setNow(deadline);
    expect(await newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending({ now: deadline, take: 50 })).toBe(1);
    await expect(prisma.newsletterSubscription.findUnique({ where: { id: "deferred-unknown" } })).resolves.toBeNull();
  });

  it.each([0, 5000])("bounds a run with %s ms provider calls", async (latency) => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    const stack = newsletterIntegrationStack({ send: async () => { stack.setNow(new Date(stack.getNow().getTime() + latency)); return { status: "sent" }; } });
    await Promise.all(Array.from({ length: 12 }, (_, i) => stack.useCases.subscribe({ email: `bounded-${i}@example.test`, sourceKey: "source", captchaToken: "ok" })));
    const result = await stack.worker.run();
    expect(result.attempts).toBe(latency === 0 ? 10 : 3);
    expect(stack.getNow().getTime() - NOW.getTime()).toBeLessThanOrEqual(20_000);
  });

  it("does not send when disabled or after the request and dependent job are purged", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: false } });
    const stack = newsletterIntegrationStack();
    await stack.useCases.subscribe({ email: "expiry@example.test", sourceKey: "source", captchaToken: "ok" });
    expect((await stack.worker.run()).attempts).toBe(0);
    await newsletterSubscriptionRetentionRepositoryPrisma.purgeExpiredPending({ now: new Date("2026-10-05T12:00:00Z"), take: 50 });
    await prisma.siteSetting.update({ where: { key: "default" }, data: { newsletterEmailEnabled: true } });
    expect((await stack.worker.run()).attempts).toBe(0);
    expect(await prisma.newsletterDeliveryJob.count()).toBe(0);
  });

  it("keeps ten-minute cooldown and reuses a valid token under a new logical request key", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    const stack = newsletterIntegrationStack();
    const input = { email: "resend@example.test", sourceKey: "source", captchaToken: "ok" };
    await stack.useCases.subscribe(input);
    await stack.worker.run();
    await stack.useCases.subscribe(input);
    expect(await prisma.newsletterDeliveryJob.count()).toBe(1);
    stack.setNow(new Date(NOW.getTime() + 600_000));
    await stack.useCases.subscribe(input);
    await stack.worker.run();
    expect(stack.messages).toHaveLength(2);
    expect(stack.messages[1].message).toEqual(stack.messages[0].message);
    expect(stack.messages[1].key).not.toBe(stack.messages[0].key);
  });

  it("atomically persists one initial job across overlapping submissions without issuing tokens", async () => {
    const useCases = acquisition();
    await Promise.all(Array.from({ length: 3 }, () => useCases.subscribe({ email: "reader@example.test", sourceKey: "source", captchaToken: "ok" })));
    const subscription = await prisma.newsletterSubscription.findUniqueOrThrow({ where: { email: "reader@example.test" } });
    expect(subscription.confirmationTokenHash).toBeNull();
    const jobs = await prisma.$queryRaw<Array<{ requestId: string; status: string }>>`SELECT "requestId", "status" FROM "NewsletterDeliveryJob"`;
    expect(jobs).toEqual([{ requestId: subscription.requestId, status: "QUEUED" }]);
  });

  it("應用程式重啟後寄信並記錄受理結果，訂閱申請仍待確認", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    await acquisition().subscribe({ email: "restart@example.test", sourceKey: "source", captchaToken: "ok" });
    let clock = NOW;
    const sent: string[] = [];
    const worker = createNewsletterDispatcher({
      warn: () => undefined,
      repo: newsletterDeliveryRepositoryPrisma, now: () => clock, createId: randomUUID,
      sleep: async (ms) => { clock = new Date(clock.getTime() + ms); },
      hashPayload: (message) => createHash("sha256").update(JSON.stringify(message)).digest("hex"),
      getRuntime: async () => ({ fingerprint: "controlled-config", context: { siteName: "Lin Blog", siteUrl: "https://example.test", privacyEmail: "privacy@example.test" },
        credentialService: createNewsletterCredentialService({ secret: "test-secret-with-at-least-32-characters", now: () => clock }),
        sender: { idempotent: true, send: async (message) => { sent.push(message.html); return { status: "sent" as const }; } },
      }),
    });
    expect((await worker.run()).accepted).toBe(1);
    expect(sent[0]).toContain("/newsletter/confirm#");
    expect(await prisma.newsletterSubscription.findUniqueOrThrow({ where: { email: "restart@example.test" } })).toMatchObject({ status: "PENDING", requestFirstAcceptedAt: NOW });
    expect((await worker.run()).attempts).toBe(0);
  });
});
