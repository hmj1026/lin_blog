import "server-only";

/** 供其他模組在自己的交易中保存變更前的內容。 */
export { findUndoableMerges, latestRevisionId, lockRevisions, recordMerge, recordToolVersion, withRevision } from "./infrastructure/prisma/record";
export { planMergeUndo, type MergeSnapshot } from "./domain/merge";
export { SINGLETON_ID } from "./domain/revision";
export type { RevisionContext } from "./application/ports";
