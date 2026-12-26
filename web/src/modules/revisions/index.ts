import "server-only";
import { createRevisionsUseCases } from "./application/use-cases";
import { revisionRepositoryPrisma } from "./infrastructure/prisma/revision.repository.prisma";
import { revisionResources } from "./infrastructure/resources";

export type { RestoreOptions, RevisionContext, RevisionDetail, RevisionSummary } from "./application/ports";
export { REVISION_LIMIT, SINGLETON_ID, isRevisionResource } from "./domain/revision";
export type { RevisionResource, Snapshot } from "./domain/revision";
export { REVISION_FIELD_LABELS, describeKeyedItems, formatRevisionValue, isBlankChange, type RevisionChange } from "./domain/revision-labels";

export const revisionsUseCases = createRevisionsUseCases({ repository: revisionRepositoryPrisma, ...revisionResources });
