import { prisma } from "@/lib/db";
import type { SitePagesRepository } from "../../application/ports";
import { readServicesPage } from "./services-page.record";

export const sitePagesRepositoryPrisma: SitePagesRepository = {
  get(key) {
    return prisma.sitePage.findUnique({ where: { key } });
  },
  getServices: () => readServicesPage(prisma),
};
