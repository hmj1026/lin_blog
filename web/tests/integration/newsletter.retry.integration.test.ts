import { createHash } from "node:crypto";
import { createNewsletterRecovery } from "@/modules/newsletter/application/recovery";
import { createNewsletterCredentialService } from "@/modules/newsletter/infrastructure/credentials/newsletter-credential";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { newsletterDeliveryRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/delivery.repository.prisma";
import { newsletterIntegrationStack } from "./helpers/newsletter";

const NOW = new Date("2026-09-05T12:00:00Z");

describe("Newsletter safe retries", () => {
  let prisma: PrismaClient;
  beforeAll(() => { prisma = createTestPrismaClient(); });
  beforeEach(async () => { await truncateAll(prisma); await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } }); });
  afterAll(async () => prisma.$disconnect());

  it("reconstructs a crashed accepted attempt after lease recovery without a second logical quota", async () => {
    const first = newsletterIntegrationStack({ repo: { ...newsletterDeliveryRepositoryPrisma, finishAttempt: async () => { throw new Error("accepted then crashed"); } } });
    await first.useCases.subscribe({ email: "accepted-crash@example.test", sourceKey: "source", captchaToken: "ok" });
    await expect(first.worker.run()).rejects.toThrow("accepted then crashed");
    const restarted = newsletterIntegrationStack({ now: new Date(NOW.getTime() + 61_000) });
    expect((await restarted.worker.run()).attempts).toBe(0);
    restarted.setNow(new Date(NOW.getTime() + 361_000));
    expect((await restarted.worker.run()).accepted).toBe(1);
    expect(restarted.messages[0].key).toBe(first.messages[0].key);
    expect(restarted.messages[0].message).toEqual(first.messages[0].message);
    expect(await prisma.newsletterSubscription.findFirst()).toMatchObject({ status: "PENDING", requestFirstAcceptedAt: NOW });
    expect(await prisma.newsletterQuotaPeriod.findUnique({ where: { id: "day:2026-09-05" } })).toMatchObject({ used: 1 });
  });

  it("改名後重試保留原信件與冪等鍵，新申請使用新站名", async () => {
    await prisma.siteSetting.update({ where: { key: "default" }, data: { siteName: "舊站" } });
    const stack = newsletterIntegrationStack({
      getSiteName: async () => (await prisma.siteSetting.findFirstOrThrow()).siteName ?? "example.test",
      send: async () => stack.messages.length === 1 ? { status: "failed", code: "RATE_LIMITED", retryAfterSeconds: 600 } : { status: "sent" },
    });
    const subscribe = (email: string) => stack.useCases.subscribe({ email, sourceKey: email, captchaToken: "ok" });
    await subscribe("before@example.test");
    await stack.worker.run();
    const { message, key } = stack.messages[0];
    expect(message.subject).toContain("舊站");
    await prisma.siteSetting.update({ where: { key: "default" }, data: { siteName: "新站" } });
    stack.setNow(new Date(NOW.getTime() + 600_000));
    expect((await stack.worker.run()).accepted).toBe(1);
    expect(stack.messages[1]).toMatchObject({ key });
    expect(stack.messages[1].message).toEqual(message);
    await subscribe("after@example.test");
    stack.setNow(new Date(NOW.getTime() + 660_000));
    expect((await stack.worker.run()).accepted).toBe(1);
    expect(stack.messages[2].message.subject).toContain("新站");
  });

  it("honors provider Retry-After beyond local backoff", async () => {
    let calls = 0;
    const stack = newsletterIntegrationStack({ send: async () => ++calls === 1 ? { status: "failed", code: "RATE_LIMITED", retryAfterSeconds: 600 } : { status: "sent" } });
    await stack.useCases.subscribe({ email: "rate-limit@example.test", sourceKey: "source", captchaToken: "ok" });
    await stack.worker.run();
    stack.setNow(new Date(NOW.getTime() + 599_999));
    expect((await stack.worker.run()).attempts).toBe(0);
    stack.setNow(new Date(NOW.getTime() + 600_000));
    expect((await stack.worker.run()).accepted).toBe(1);
    expect(await prisma.newsletterQuotaPeriod.findUnique({ where: { id: "day:2026-09-05" } })).toMatchObject({ used: 1 });
  });

  it("lets only an administrator test probe an authentication pause and resumes after it is accepted", async () => {
    let authorized = false;
    const stack = newsletterIntegrationStack({ testRecipient: "admin@example.test", send: async () => authorized ? { status: "sent" } : { status: "failed", code: "AUTHENTICATION" } });
    const requestTest = (id: string) => newsletterDeliveryRepositoryPrisma.enqueueTest({ id, fingerprint: "controlled-configuration", now: stack.getNow() });
    await stack.useCases.subscribe({ email: "first@example.test", sourceKey: "source", captchaToken: "ok" });
    expect((await stack.worker.run()).failed).toBe(1);
    await stack.useCases.subscribe({ email: "waiting@example.test", sourceKey: "source", captchaToken: "ok" });
    stack.setNow(new Date(NOW.getTime() + 60_000));
    expect(await stack.worker.run()).toMatchObject({ attempts: 0, blocked: "AUTHENTICATION" });

    await requestTest("still-broken");
    expect(await stack.worker.run()).toMatchObject({ attempts: 1, failed: 1, blocked: "AUTHENTICATION" });
    expect(await prisma.newsletterDeliveryJob.count({ where: { status: "QUEUED", purpose: "confirmation" } })).toBe(1);

    authorized = true;
    stack.setNow(new Date(NOW.getTime() + 120_000));
    await requestTest("repaired");
    expect(await stack.worker.run()).toMatchObject({ attempts: 2, accepted: 2, blocked: null });
    expect(await prisma.newsletterWorkerState.findUnique({ where: { id: "default" } })).toMatchObject({ pauseCode: null, pausedFingerprint: null });
  });

  it("stops a management retry at its 30-minute token expiry", async () => {
    await prisma.newsletterSubscription.create({ data: { id: "management-expiry", email: "management-expiry@example.test", status: "CONFIRMED", confirmedAt: NOW, requestedAt: NOW } });
    const stack = newsletterIntegrationStack({ send: async () => ({ status: "unknown", code: "TRANSPORT_ERROR" }) });
    await stack.useCases.requestManagement({ email: "management-expiry@example.test", sourceKey: "source", captchaToken: "ok" });
    await stack.worker.run();
    const before = await prisma.newsletterSubscription.findFirst();
    stack.setNow(new Date(NOW.getTime() + 1_800_000));
    expect((await stack.worker.run()).attempts).toBe(0);
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ status: "UNKNOWN", errorCode: "TOKEN_EXPIRED", nextAttemptAt: null });
    expect((await prisma.newsletterSubscription.findFirst())?.managementTokenHash).toBe(before?.managementTokenHash);
  });

  it.each(["configuration", "recipient"])("stops unsafe retry after %s changes", async (change) => {
    const stack = newsletterIntegrationStack({ send: async () => ({ status: "unknown", code: "TRANSPORT_ERROR" }) });
    await stack.useCases.subscribe({ email: "change@example.test", sourceKey: "source", captchaToken: "ok" });
    await stack.worker.run();
    if (change === "recipient") await prisma.newsletterSubscription.updateMany({ data: { email: "changed@example.test" } });
    const restarted = newsletterIntegrationStack({ now: new Date(NOW.getTime() + 300_000), fingerprint: change === "configuration" ? "changed" : "controlled-configuration" });
    expect((await restarted.worker.run()).attempts).toBe(0);
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ status: "UNKNOWN", errorCode: "PAYLOAD_CHANGED", nextAttemptAt: null, quotaReservedAt: NOW });
  });

  it("purges completed metadata at 30 days without clearing a current quota reservation", async () => {
    const cutoff = new Date(NOW.getTime() - 30 * 86_400_000);
    await prisma.newsletterDeliveryJob.createMany({ data: [
      { id: "old-completed", purpose: "test", idempotencyKey: "old-completed", status: "ACCEPTED", completedAt: cutoff },
      { id: "recent-completed", purpose: "test", idempotencyKey: "recent-completed", status: "ACCEPTED", completedAt: new Date(cutoff.getTime() + 1) },
      { id: "unresolved", purpose: "test", idempotencyKey: "unresolved", status: "UNKNOWN", uncertain: true, nextAttemptAt: null, requestedAt: cutoff },
    ] });
    await prisma.newsletterQuotaPeriod.create({ data: { id: "month:2026-09", used: 1, expiresAt: new Date("2026-11-01") } });
    const recovery = createNewsletterRecovery({ repo: newsletterDeliveryRepositoryPrisma, now: () => NOW, getRuntime: async () => null, hashPayload: () => "unused" });
    expect(await recovery.purgeCompleted(50)).toBe(1);
    expect(await prisma.newsletterDeliveryJob.count()).toBe(2);
    expect(await prisma.newsletterQuotaPeriod.findUnique({ where: { id: "month:2026-09" } })).toMatchObject({ used: 1 });
  });

  it("keeps manual retries idempotent and a reviewed closure does not claim acceptance or release unknown quota", async () => {
    const stack = newsletterIntegrationStack({ send: async () => ({ status: "unknown", code: "TRANSPORT_ERROR" }) });
    await stack.useCases.subscribe({ email: "review@example.test", sourceKey: "source", captchaToken: "ok" });
    await stack.worker.run();
    const recovery = createNewsletterRecovery({ repo: newsletterDeliveryRepositoryPrisma, now: () => NOW,
      hashPayload: (message) => createHash("sha256").update(JSON.stringify(message)).digest("hex"),
      getRuntime: async () => ({ fingerprint: "controlled-configuration", context: { siteName: "Lin Blog", siteUrl: "https://example.test", privacyEmail: "privacy@example.test" },
        credentialService: createNewsletterCredentialService({ secret: "integration-secret-with-at-least-32-characters", now: () => NOW }),
        sender: { idempotent: true, send: async () => { throw new Error("Recovery must never send directly"); } },
      }),
    });
    const [item] = await recovery.list();
    expect(item.canRetry).toBe(true);
    await Promise.all([recovery.operate({ id: item.id, action: "retry" }), recovery.operate({ id: item.id, action: "retry" })]);
    expect(await prisma.newsletterDeliveryJob.findUnique({ where: { id: item.id } })).toMatchObject({ attempts: 1, nextAttemptAt: new Date(NOW.getTime() + 300_000) });
    await Promise.all([recovery.operate({ id: item.id, action: "close" }), recovery.operate({ id: item.id, action: "close" })]);
    expect(await prisma.newsletterDeliveryJob.findUnique({ where: { id: item.id } })).toMatchObject({ status: "CANCELLED", acceptedAt: null, quotaReservedAt: NOW });
    expect(await prisma.newsletterSubscription.findFirst()).toMatchObject({ status: "PENDING", requestFirstAcceptedAt: NOW });
    expect(await prisma.newsletterQuotaPeriod.findUnique({ where: { id: "day:2026-09-05" } })).toMatchObject({ used: 1 });
  });

  it("stops after four attempts with 5-minute, 30-minute and 2-hour backoff", async () => {
    const stack = newsletterIntegrationStack({ send: async () => ({ status: "unknown", code: "PROVIDER_ERROR" }) });
    await stack.useCases.subscribe({ email: "backoff@example.test", sourceKey: "source", captchaToken: "ok" });
    const offsets = [0, 300_000, 2_100_000, 9_300_000];
    for (const offset of offsets) { stack.setNow(new Date(NOW.getTime() + offset)); expect((await stack.worker.run()).attempts).toBe(1); }
    stack.setNow(new Date(NOW.getTime() + 10_000_000));
    expect((await stack.worker.run()).attempts).toBe(0);
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ status: "UNKNOWN", attempts: 4, nextAttemptAt: null });
    expect(new Set(stack.messages.map((message) => message.key)).size).toBe(1);
  });

  it("does not release an earlier unknown reservation when an unsent retry runs out of time", async () => {
    const stack = newsletterIntegrationStack({ send: async () => ({ status: "unknown", code: "TRANSPORT_ERROR" }) });
    await stack.useCases.subscribe({ email: "abort-retry@example.test", sourceKey: "source", captchaToken: "ok" });
    await stack.worker.run();
    const retryAt = new Date(NOW.getTime() + 300_000);
    const resumed = newsletterIntegrationStack({ now: retryAt, repo: { ...newsletterDeliveryRepositoryPrisma,
      startNext: async (input) => { const result = await newsletterDeliveryRepositoryPrisma.startNext(input); resumed.setNow(new Date(retryAt.getTime() + 17_000)); return result; },
    } });
    expect((await resumed.worker.run()).attempts).toBe(0);
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ status: "UNKNOWN", attempts: 1, quotaReservedAt: NOW });
    expect(await prisma.newsletterQuotaPeriod.findUnique({ where: { id: "day:2026-09-05" } })).toMatchObject({ used: 1 });
  });

  it.each([23, 24])("requires manual review at %s hours without changing keys or issuing replacement credentials", async (hours) => {
    const stack = newsletterIntegrationStack({ send: async () => ({ status: "unknown", code: "TRANSPORT_ERROR" }) });
    await stack.useCases.subscribe({ email: "window@example.test", sourceKey: "source", captchaToken: "ok" });
    await stack.worker.run();
    const before = await prisma.newsletterSubscription.findFirst();
    stack.setNow(new Date(NOW.getTime() + hours * 3_600_000));
    expect((await stack.worker.run()).attempts).toBe(0);
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ status: "UNKNOWN", attempts: 1, nextAttemptAt: null, errorCode: "RETRY_WINDOW_EXPIRED" });
    expect((await prisma.newsletterSubscription.findFirst())?.confirmationTokenHash).toBe(before?.confirmationTokenHash);
  });

  it("keeps quota conservatively when a later rejection cannot disprove earlier acceptance", async () => {
    let calls = 0;
    const stack = newsletterIntegrationStack({ send: async () => ++calls === 1 ? { status: "unknown", code: "TRANSPORT_ERROR" } : { status: "failed", code: "INVALID_REQUEST" } });
    await stack.useCases.subscribe({ email: "uncertain@example.test", sourceKey: "source", captchaToken: "ok" });
    await stack.worker.run();
    stack.setNow(new Date(NOW.getTime() + 300_000));
    await stack.worker.run();
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ status: "UNKNOWN", uncertain: true, attempts: 2, acceptedAt: null, nextAttemptAt: null, quotaReservedAt: NOW });
    expect(await prisma.newsletterSubscription.findFirst()).toMatchObject({ status: "PENDING", requestFirstAcceptedAt: NOW });
    expect(await prisma.newsletterQuotaPeriod.findUnique({ where: { id: "day:2026-09-05" } })).toMatchObject({ used: 1 });
  });

  it("retries an unknown response after five minutes with the same key and payload and one reservation", async () => {
    let calls = 0;
    const stack = newsletterIntegrationStack({ send: async () => ++calls === 1 ? { status: "unknown", code: "TRANSPORT_ERROR" } : { status: "sent" } });
    await stack.useCases.subscribe({ email: "retry@example.test", sourceKey: "source", captchaToken: "ok" });
    expect((await stack.worker.run()).unknown).toBe(1);
    stack.setNow(new Date(NOW.getTime() + 299_999));
    expect((await stack.worker.run()).attempts).toBe(0);
    stack.setNow(new Date(NOW.getTime() + 300_000));
    expect((await stack.worker.run()).accepted).toBe(1);
    expect(stack.messages[1].key).toBe(stack.messages[0].key);
    expect(stack.messages[1].message).toEqual(stack.messages[0].message);
    expect(await prisma.newsletterQuotaPeriod.findUnique({ where: { id: "day:2026-09-05" } })).toMatchObject({ used: 1 });
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ status: "ACCEPTED", attempts: 2 });
    expect(await prisma.newsletterSubscription.findFirst()).toMatchObject({ requestFirstAcceptedAt: NOW });
  });

  it("does not establish a possible-acceptance anchor after a known provider rejection", async () => {
    const stack = newsletterIntegrationStack({ send: async () => ({ status: "failed" as const, code: "INVALID_REQUEST" as const }) });
    await stack.useCases.subscribe({ email: "rejected@example.test", sourceKey: "source", captchaToken: "ok" });
    expect((await stack.worker.run()).failed).toBe(1);
    expect(await prisma.newsletterDeliveryJob.findFirst()).toMatchObject({ status: "FAILED", uncertain: false, acceptedAt: null });
    expect(await prisma.newsletterSubscription.findFirst()).toMatchObject({ status: "PENDING", requestFirstAcceptedAt: null });
  });
});
