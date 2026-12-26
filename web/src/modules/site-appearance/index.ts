import { logger } from "@/lib/logger";
import { createSiteAppearanceUseCases } from "./application/use-cases";
import { siteAppearanceRepositoryPrisma } from "./infrastructure/prisma/site-appearance.repository.prisma";

export const siteAppearanceUseCases = createSiteAppearanceUseCases({
  repo: siteAppearanceRepositoryPrisma,
  onInvalid: (problem) => logger.error("appearance.stored_value_invalid", problem),
});

export { describeFeaturedCaseIneligibility, isEligibleFeaturedCase } from "./domain/featured-case";
