import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { siteSettingsUseCases } from "@/modules/site-settings";

describe("Newsletter settings persistence", () => {
  let prisma: PrismaClient;
  beforeAll(() => { prisma = createTestPrismaClient(); });
  beforeEach(async () => truncateAll(prisma));
  afterAll(async () => prisma.$disconnect());

  it("persists independent collection and email switches through the application boundary", async () => {
    await siteSettingsUseCases.updateNewsletterSettings({ showNewsletter: true, newsletterEmailEnabled: false });
    expect(await siteSettingsUseCases.getNewsletterSettings()).toEqual({ showNewsletter: true, newsletterEmailEnabled: false });
    await siteSettingsUseCases.updateNewsletterSettings({ newsletterEmailEnabled: true });
    expect(await siteSettingsUseCases.getNewsletterSettings()).toEqual({ showNewsletter: true, newsletterEmailEnabled: true });
  });
});
