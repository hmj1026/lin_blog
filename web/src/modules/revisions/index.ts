import { revisionRepositoryPrisma } from "./infrastructure/prisma/revision.repository.prisma";

export type { RevisionContext, RevisionDetail, RevisionSummary } from "./application/ports";
export { REVISION_LIMIT, SINGLETON_ID, changedFields, isRevisionResource, toSnapshot } from "./domain/revision";
export type { RevisionResource, Snapshot } from "./domain/revision";

export const revisionsUseCases = {
  listRevisions: revisionRepositoryPrisma.list,
  getRevision: revisionRepositoryPrisma.get,
};
