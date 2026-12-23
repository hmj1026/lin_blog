import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { createNewsletterAdministration } from "@/modules/newsletter/application/administration";
import { newsletterDeliveryRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/delivery.repository.prisma";
import { newsletterIntegrationStack } from "./helpers/newsletter";

const NOW = new Date("2026-09-05T12:00:00Z");

describe("Newsletter administrator delivery", () => {
  let prisma: PrismaClient;
  beforeAll(() => { prisma = createTestPrismaClient(); });
  beforeEach(async () => truncateAll(prisma));
  afterAll(async () => prisma.$disconnect());

  it("expires readiness at 24 hours and invalidates evidence immediately when configuration changes", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    let now = NOW;
    let fingerprint = "controlled-configuration";
    const admin = createNewsletterAdministration({ repo: newsletterDeliveryRepositoryPrisma, now: () => now, createId: randomUUID,
      getConfiguration: async () => ({ emailEnabled: true, missingKeys: [], fingerprint }),
    });
    await admin.requestTest();
    const stack = newsletterIntegrationStack({ testRecipient: "fixed-admin@example.test" });
    await stack.worker.run();
    now = new Date(NOW.getTime() + 86_400_000 - 1);
    expect((await admin.getStatus()).ready).toBe(true);
    now = new Date(NOW.getTime() + 86_400_000);
    expect((await admin.getStatus()).ready).toBe(false);
    now = NOW;
    fingerprint = "changed-configuration";
    expect((await admin.getStatus()).ready).toBe(false);
    await admin.requestTest();
    expect((await stack.worker.run()).attempts).toBe(0);
    expect(await prisma.newsletterDeliveryJob.findFirst({ where: { configurationFingerprint: fingerprint } })).toMatchObject({ status: "CANCELLED" });
  });

  it("keeps ordinary confirmation service available after a failed administrator test", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    const admin = createNewsletterAdministration({ repo: newsletterDeliveryRepositoryPrisma, now: () => NOW, createId: randomUUID,
      getConfiguration: async () => ({ emailEnabled: true, missingKeys: [], fingerprint: "controlled-configuration" }),
    });
    await admin.requestTest();
    const stack = newsletterIntegrationStack({ testRecipient: "fixed-admin@example.test", send: async (message) => message.to === "fixed-admin@example.test" ? { status: "failed", code: "INVALID_REQUEST" } : { status: "sent" } });
    expect((await stack.worker.run()).failed).toBe(1);
    expect((await admin.getStatus()).ready).toBe(false);
    await stack.useCases.subscribe({ email: "ordinary@example.test", sourceKey: "source", captchaToken: "ok" });
    expect((await stack.worker.run()).accepted).toBe(1);
    expect((await admin.getStatus()).quota.dailyUsed).toBe(1);
  });

  it.each([{ emailEnabled: false, missingKeys: [] }, { emailEnabled: true, missingKeys: ["NEWSLETTER_TEST_EMAIL"] }])("does not create tests before enabled and configured: %j", async (config) => {
    const admin = createNewsletterAdministration({ repo: newsletterDeliveryRepositoryPrisma, now: () => NOW, createId: randomUUID,
      getConfiguration: async () => ({ ...config, fingerprint: "controlled-configuration" }),
    });
    await expect(admin.requestTest()).rejects.toThrow();
    expect(await prisma.newsletterDeliveryJob.count()).toBe(0);
  });

  it("deduplicates pending tests and uses the worker to send only to the configured mailbox without Subscriber data", async () => {
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    const admin = createNewsletterAdministration({ repo: newsletterDeliveryRepositoryPrisma, now: () => NOW, createId: randomUUID,
      getConfiguration: async () => ({ emailEnabled: true, missingKeys: [], fingerprint: "controlled-configuration" }),
    });
    const jobs = await Promise.all([admin.requestTest(), admin.requestTest()]);
    expect(jobs[0].id).toBe(jobs[1].id);
    expect(await prisma.newsletterSubscription.count()).toBe(0);
    expect((await admin.getStatus()).ready).toBe(false);
    const stack = newsletterIntegrationStack({ testRecipient: "fixed-admin@example.test" });
    expect((await stack.worker.run()).accepted).toBe(1);
    expect(stack.messages[0].message.to).toBe("fixed-admin@example.test");
    expect(stack.messages[0].message.html).not.toContain("/newsletter/confirm");
    expect(await prisma.newsletterSubscription.count()).toBe(0);
    expect((await admin.getStatus()).ready).toBe(true);
  });
});
