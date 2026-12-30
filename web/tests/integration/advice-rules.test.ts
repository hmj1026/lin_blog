import { afterAll, beforeEach, expect, it } from "vitest";
import { siteSettingsUseCases } from "@/modules/site-settings";
import { adviceRules } from "@/modules/traffic-reports";
import { DEFAULT_ADVICE_RULES } from "@/modules/traffic-reports/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
beforeEach(() => truncateAll(prisma));
afterAll(() => prisma.$disconnect());

it("門檻存在站點設定但不進公開的設定內容，也不影響其他設定", async () => {
  expect(await adviceRules.get()).toEqual(DEFAULT_ADVICE_RULES);

  const rules = { ...DEFAULT_ADVICE_RULES, minSessions: 50 };
  await adviceRules.update(rules);
  await prisma.siteSetting.update({ where: { key: "default" }, data: { siteName: "測試站" } });
  await adviceRules.update({ ...rules, aiShare: 40 });

  expect(await adviceRules.get()).toEqual({ ...rules, aiShare: 40 });
  const settings = await siteSettingsUseCases.getDefault();
  expect(settings).toMatchObject({ siteName: "測試站" });
  expect(settings).not.toHaveProperty("trafficAdviceRules");
});
