import { logger } from "@/lib/logger";
import { createSiteAppearanceUseCases } from "./application/use-cases";
import { siteAppearanceRepositoryPrisma } from "./infrastructure/prisma/site-appearance.repository.prisma";

export const siteAppearanceUseCases = createSiteAppearanceUseCases({
  repo: siteAppearanceRepositoryPrisma,
  onInvalid: (part) => logger.error("appearance.homepage_invalid", { part }),
});
