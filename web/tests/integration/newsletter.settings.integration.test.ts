import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { siteSettingsUseCases } from "@/modules/site-settings";

describe("Newsletter settings persistence", () => {
  let prisma: PrismaClient;
  beforeAll(() => { prisma = createTestPrismaClient(); });
  beforeEach(async () => truncateAll(prisma));
  afterAll(async () => prisma.$disconnect());

  it.each([30, 180, 365])("persists a %s-day deferred policy", async (days) => {
    await siteSettingsUseCases.updateNewsletterSettings({ newsletterRetentionDays: days });
    expect(await siteSettingsUseCases.getNewsletterSettings()).toMatchObject({ newsletterRetentionDays: days });
  });

  it.each([29, 366, 30.5, "180", null])("rejects invalid retention %s before writing", async (days) => {
    await expect(siteSettingsUseCases.updateNewsletterSettings({ newsletterRetentionDays: days })).rejects.toThrow();
    expect(await prisma.siteSetting.count()).toBe(0);
  });

  it("persists independent collection and email switches through the application boundary", async () => {
    await siteSettingsUseCases.updateNewsletterSettings({ showNewsletter: true, newsletterEmailEnabled: false, newsletterRetentionDays: 180 });
    expect(await siteSettingsUseCases.getNewsletterSettings()).toEqual({ showNewsletter: true, newsletterEmailEnabled: false, newsletterRetentionDays: 180 });
    await siteSettingsUseCases.updateNewsletterSettings({ newsletterEmailEnabled: true, newsletterRetentionDays: 180 });
    expect(await siteSettingsUseCases.getNewsletterSettings()).toEqual({ showNewsletter: true, newsletterEmailEnabled: true, newsletterRetentionDays: 180 });
  });
});
