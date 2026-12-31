import { createSitePagesUseCases } from "./application/use-cases";
import { sitePagesRepositoryPrisma } from "./infrastructure/prisma/site-pages.repository.prisma";

export type { SitePageRecord } from "./domain/site-page";
export type { ServicesPage } from "./domain/services-page";
export const sitePagesUseCases = createSitePagesUseCases(sitePagesRepositoryPrisma);
