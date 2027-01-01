import "server-only";
import { createToolDraftUseCases, createToolsUseCases } from "./application/use-cases";
import { toolRepositoryPrisma } from "./infrastructure/prisma/tool.repository.prisma";

export const toolsUseCases = createToolsUseCases(toolRepositoryPrisma);
export const toolDraftUseCases = createToolDraftUseCases(toolRepositoryPrisma);
export { toolQueriesPrisma as toolPublicQueries } from "./infrastructure/prisma/tool-queries.prisma";

export { ToolPublishError, ToolValidationError } from "./domain/errors";
export type { ToolPublishProblem } from "./domain/publish-check";
export { describeToolContent } from "./domain/describe";
