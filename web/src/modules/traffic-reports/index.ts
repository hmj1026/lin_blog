import "server-only";
import { env } from "@/env";
import { logger } from "@/lib/logger";
import { createAdviceRules } from "./application/advice-rules";
import { createTrafficReportUseCases } from "./application/use-cases";
import { createGoogleClient } from "./infrastructure/google/client";
import { resolveGoogleConnection } from "./infrastructure/google/config";
import { createGa4SessionSource } from "./infrastructure/google/ga4";
import { createSearchConsoleSource } from "./infrastructure/google/search-console";
import { adviceRulesRepositoryPrisma } from "./infrastructure/prisma/advice-rules.repository.prisma";

const { ga4, searchConsole } = resolveGoogleConnection({
  serviceAccountKey: env.GOOGLE_SERVICE_ACCOUNT_KEY_BASE64,
  ga4PropertyId: env.GA4_PROPERTY_ID,
  searchConsoleSiteUrl: env.SEARCH_CONSOLE_SITE_URL,
});

export const trafficReportUseCases = createTrafficReportUseCases({
  sessions: ga4.status === "ready"
    ? { status: "ready", source: createGa4SessionSource(createGoogleClient(ga4.account), ga4.propertyId) }
    : ga4,
  search: searchConsole.status === "ready"
    ? { status: "ready", source: createSearchConsoleSource(createGoogleClient(searchConsole.account), searchConsole.siteUrl) }
    : searchConsole,
  warn: logger.warn,
});

export const adviceRules = createAdviceRules({ rules: adviceRulesRepositoryPrisma });

export type { TrafficReport } from "./application/use-cases";
export type { ReportFailureCode } from "./domain/report";
