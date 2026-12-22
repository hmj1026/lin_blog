import { createSiteAppearanceUseCases } from "./application/use-cases";
import { siteAppearanceRepositoryPrisma } from "./infrastructure/prisma/site-appearance.repository.prisma";

export const siteAppearanceUseCases = createSiteAppearanceUseCases({ repo: siteAppearanceRepositoryPrisma });
