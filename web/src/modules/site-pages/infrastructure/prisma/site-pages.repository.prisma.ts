import { prisma } from "@/lib/db";
import type { SitePagesRepository } from "../../application/ports";

export const sitePagesRepositoryPrisma: SitePagesRepository = {
  get(key) {
    return prisma.sitePage.findUnique({ where: { key } });
  },
};
