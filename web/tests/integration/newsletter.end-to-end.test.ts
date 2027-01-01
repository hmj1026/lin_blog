import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { newsletterIntegrationStack } from "./helpers/newsletter";


/** 從 source-controlled Email template 的 fragment URL 擷取 opaque token。 */
function tokenFromHtml(html: string): string {
  const token = html.match(/newsletter\/(?:confirm|manage)#([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error("Expected a Newsletter fragment token in the Email template");
  return token;
}

describe("Newsletter lifecycle integration (real Prisma stack)", () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrismaClient();
  });
  afterAll(async () => prisma.$disconnect());
  beforeEach(async () => truncateAll(prisma));

  it("runs request → confirmation Email → confirm → management Email → unsubscribe → re-request", async () => {
    const stack = newsletterIntegrationStack();
    const useCases = stack.useCases;
    await prisma.siteSetting.create({ data: { key: "default", newsletterEmailEnabled: true } });
    const request = {
      email: " Reader@Newsletter-E2E.test ",
      captchaToken: "captcha",
      sourceKey: "source",
    };

    const subscription = await useCases.subscribe(request);
    expect(subscription.status).toBe("accepted");
    expect((await stack.worker.run()).accepted).toBe(1);
    const confirmationToken = tokenFromHtml(stack.messages[0].message.html);

    await expect(useCases.confirm({ token: confirmationToken, name: "  Reader  " })).resolves.toEqual({
      status: "confirmed",
    });
    await expect(useCases.confirm({ token: confirmationToken, name: "Reader" })).resolves.toEqual({
      status: "confirmed",
    });

    const management = await useCases.requestManagement(request);
    expect(management.status).toBe("accepted");
    expect((await stack.worker.run()).accepted).toBe(1);
    const managementToken = tokenFromHtml(stack.messages[1].message.html);

    await expect(useCases.unsubscribe({ token: managementToken })).resolves.toEqual({ status: "unsubscribed" });
    await expect(useCases.unsubscribe({ token: managementToken })).resolves.toEqual({ status: "unsubscribed" });

    const resubscription = await useCases.subscribe(request);
    expect(resubscription.status).toBe("accepted");
    await expect(
      prisma.newsletterSubscription.findUnique({ where: { email: "reader@newsletter-e2e.test" } })
    ).resolves.toMatchObject({ status: "PENDING", name: null, lastUnsubscribedAt: stack.getNow() });
    expect(stack.messages).toHaveLength(2);
  });
});
