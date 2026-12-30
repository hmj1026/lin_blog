import { prisma } from "@/lib/db";
import type { AdviceRulesRepository } from "../../application/ports";

/** 與站點設定同一筆資料；這個欄位不進公開的站點設定回應。 */
const KEY = "default";

export const adviceRulesRepositoryPrisma: AdviceRulesRepository = {
  async read() {
    const setting = await prisma.siteSetting.findUnique({ where: { key: KEY }, select: { trafficAdviceRules: true } });
    return setting?.trafficAdviceRules ?? null;
  },

  async write(rules) {
    await prisma.siteSetting.upsert({
      where: { key: KEY },
      create: { key: KEY, trafficAdviceRules: rules },
      update: { trafficAdviceRules: rules },
      select: { key: true },
    });
  },
};
