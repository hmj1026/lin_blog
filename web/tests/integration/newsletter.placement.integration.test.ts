import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { newsletterIntegrationStack } from "./helpers/newsletter";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { newsletterSubscriptionListRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-list.repository.prisma";
import { classifyBackfillSubscription } from "@/modules/newsletter/application/backfill-eligibility";
import { toNewsletterSubscriptionRecord } from "@/modules/newsletter/infrastructure/prisma/mappers";
import { siteSettingsUseCases } from "@/modules/site-settings";

const prisma = createTestPrismaClient();
const NOW = new Date("2026-09-05T12:00:00Z");
const request = (email: string) => ({ email, sourceKey: "source", captchaToken: "ok" });
const list = () => newsletterSubscriptionListRepositoryPrisma.list({ status: "PENDING", page: 1, pageSize: 20 });

describe("訂閱位置與確認信提示（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("新申請保存位置，改版前的資料沒有位置", async () => {
    await prisma.newsletterSubscription.create({ data: { id: "legacy", email: "legacy@example.test", createdAt: new Date("2025-01-01T00:00:00Z") } });
    const { useCases } = newsletterIntegrationStack({ deferred: true });

    await useCases.subscribe({ ...request("new@example.test"), placement: "ARTICLE" });

    expect((await list()).items.map((item) => [item.email, item.placement])).toEqual([
      ["new@example.test", "ARTICLE"],
      ["legacy@example.test", null],
    ]);
  });

  it("位置不影響補寄資格", async () => {
    const { useCases } = newsletterIntegrationStack({ deferred: true });
    await useCases.subscribe({ ...request("with@example.test"), placement: "FOOTER" });
    await useCases.subscribe(request("without@example.test"));

    const rows = await prisma.newsletterSubscription.findMany();
    const eligibility = rows.map((row) => classifyBackfillSubscription(toNewsletterSubscriptionRecord(row), { now: NOW, hasPendingWork: false }));

    expect(eligibility).toEqual(["ELIGIBLE", "ELIGIBLE"]);
    expect(rows.map((row) => row.subscribePlacement).sort()).toEqual(["FOOTER", null]);
  });

  it("確認信提示與訂閱文案可清空，且不改動開關", async () => {
    await siteSettingsUseCases.updateNewsletterSettings({ showNewsletter: true, newsletterTitle: " 週報 ", newsletterConfirmHint: "查看垃圾信匣" });
    expect(await siteSettingsUseCases.getNewsletterSettings()).toMatchObject({
      showNewsletter: true, newsletterTitle: "週報", newsletterDesc: null, newsletterConfirmHint: "查看垃圾信匣",
    });

    await siteSettingsUseCases.updateNewsletterSettings({ newsletterTitle: "" });

    expect(await siteSettingsUseCases.getNewsletterSettings()).toMatchObject({
      showNewsletter: true, newsletterTitle: null, newsletterConfirmHint: "查看垃圾信匣",
    });
  });
});
