import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { createNewsletterUseCases } from "@/modules/newsletter/application/use-cases";
import { createNewsletterCredentialService } from "@/modules/newsletter/infrastructure/credentials/newsletter-credential";
import { subscriberListRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/subscriber-list.repository.prisma";
import { subscriberWriteRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/subscriber-write.repository.prisma";
import { createFakeTransactionalEmailSender } from "@/test/fakes/newsletter-email-sender";

const NOW = new Date("2026-09-05T12:00:00.000Z");

/** 從 source-controlled Email template 的 fragment URL 擷取 opaque token。 */
function tokenFromHtml(html: string): string {
  const token = html.match(/newsletter\/(?:confirm|manage)#([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error("Expected a Newsletter fragment token in the Email template");
  return token;
}

/** 組裝真實 Prisma repositories 與可控外部邊界的 integration stack。 */
function buildUseCases() {
  const credentialService = createNewsletterCredentialService({
    secret: "integration-secret-with-at-least-32-characters",
    now: () => NOW,
  });
  return createNewsletterUseCases({
    writeRepo: subscriberWriteRepositoryPrisma,
    listRepo: subscriberListRepositoryPrisma,
    credentialService,
    captchaVerifier: { verify: async () => ({ ok: true }) },
    rateLimiter: { check: async () => ({ allowed: true }) },
    getAcquisitionConfig: async () => ({ delivery: {
      siteUrl: "https://example.com",
      privacyEmail: "privacy@example.com",
    } }),
    now: () => NOW,
    createId: randomUUID,
  });
}

describe("Newsletter lifecycle integration (real Prisma stack)", () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrismaClient();
  });
  afterAll(async () => prisma.$disconnect());
  beforeEach(async () => truncateAll(prisma));

  it("runs request → confirmation Email → confirm → management Email → unsubscribe → re-request", async () => {
    const useCases = buildUseCases();
    const fakeEmail = createFakeTransactionalEmailSender();
    const request = {
      email: " Reader@Newsletter-E2E.test ",
      captchaToken: "captcha",
      sourceKey: "source",
    };

    const subscription = await useCases.subscribe(request);
    expect(subscription.status).toBe("accepted");
    if (subscription.status !== "accepted" || !subscription.delivery) throw new Error("expected delivery");
    await fakeEmail.sender.send(subscription.delivery.message);
    const confirmationToken = tokenFromHtml(subscription.delivery.message.html);

    await expect(useCases.confirm({ token: confirmationToken, name: "  Reader  " })).resolves.toEqual({
      status: "confirmed",
    });
    await expect(useCases.confirm({ token: confirmationToken, name: "Reader" })).resolves.toEqual({
      status: "confirmed",
    });

    const management = await useCases.requestManagement(request);
    expect(management.status).toBe("accepted");
    if (management.status !== "accepted" || !management.delivery) throw new Error("expected management delivery");
    await fakeEmail.sender.send(management.delivery.message);
    const managementToken = tokenFromHtml(management.delivery.message.html);

    await expect(useCases.unsubscribe({ token: managementToken })).resolves.toEqual({ status: "unsubscribed" });
    await expect(useCases.unsubscribe({ token: managementToken })).resolves.toEqual({ status: "unsubscribed" });

    const resubscription = await useCases.subscribe(request);
    expect(resubscription.status).toBe("accepted");
    await expect(
      prisma.subscriber.findUnique({ where: { email: "reader@newsletter-e2e.test" } })
    ).resolves.toMatchObject({ status: "PENDING", name: null, lastUnsubscribedAt: NOW });
    expect(fakeEmail.messages).toHaveLength(2);
  });

  it("lists only confirmed rows by default through the application query", async () => {
    const useCases = buildUseCases();
    await prisma.subscriber.createMany({
      data: [
        { email: "pending@newsletter-e2e.test", status: "PENDING" },
        { email: "confirmed@newsletter-e2e.test", status: "CONFIRMED", confirmedAt: NOW },
      ],
    });

    const result = await useCases.listSubscribers({ page: 1, pageSize: 20 });

    expect(result.status).toBe("CONFIRMED");
    expect(result.items.map((item) => item.email)).toEqual(["confirmed@newsletter-e2e.test"]);
  });
});
