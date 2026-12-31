import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { SINGLETON_ID, latestRevisionId, lockRevisions, type RevisionContext } from "@/modules/revisions/record";
import { writeHomepage, type Homepage } from "@/modules/site-appearance/draft";
import { writeCollaboration, writeServices, type ServicesPage, type SitePageRecord } from "@/modules/site-pages/draft";
import { writeAbout, type AboutDraft } from "@/modules/site-settings/draft";
import type { DraftRecord, PageDraftRepository, PublishedChanges } from "../../application/ports";
import type { DraftPage } from "../../domain";

type Tx = Prisma.TransactionClient;

const fieldsOnly = (changed: Promise<string[]>) => changed.then((changedFields) => ({ changedFields }));

const PUBLISHERS: Record<DraftPage, (tx: Tx, content: object, revision: RevisionContext) => Promise<PublishedChanges>> = {
  homepage: (tx, content, revision) => writeHomepage(tx, content as Homepage, revision),
  about: (tx, content, revision) => fieldsOnly(writeAbout(tx, content as AboutDraft, revision)),
  collaboration: (tx, content, revision) => fieldsOnly(writeCollaboration(tx, content as SitePageRecord, revision)),
  services: (tx, content, revision) => fieldsOnly(writeServices(tx, content as ServicesPage, revision)),
};

const target = (page: DraftPage) => ({ resource: page, id: SINGLETON_ID });

async function read(client: Tx, page: DraftPage): Promise<DraftRecord | null> {
  const row = await client.pageDraft.findUnique({ where: { page } });
  if (!row) return null;
  const editor = row.editorId
    // 含已刪除：草稿編輯者名稱即使帳號停用仍須顯示
    ? await client.user.findUnique({ where: { id: row.editorId }, select: { name: true, email: true } })
    : null;
  return {
    content: row.content as object,
    revision: row.revision,
    baseRevision: row.baseRevision,
    restored: row.restored,
    editorName: editor?.name || editor?.email || null,
    updatedAt: row.updatedAt,
  };
}

export const pageDraftRepositoryPrisma: PageDraftRepository = {
  get: (page) => read(prisma, page),
  publicRevision: (page) => latestRevisionId(prisma, target(page)),

  locked: (page, work) => prisma.$transaction(async (tx) => {
    // 取鎖順序固定：草稿 → 公開內容的變更紀錄 → 媒體引用
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`page-draft:${page}`}, 0))`;
    await lockRevisions(tx, target(page));
    return work({
      get: () => read(tx, page),

      async put({ content, ...data }) {
        // 與媒體刪除互斥，刪除方才看得到草稿新增的引用
        await lockMediaReferencesShared(tx);
        const json = content as Prisma.InputJsonValue;
        await tx.pageDraft.upsert({ where: { page }, create: { page, content: json, ...data }, update: { content: json, ...data } });
        await tx.$executeRaw`UPDATE "PageDraft" SET "revision" = nextval(pg_get_serial_sequence('"PageDraft"', 'revision')) WHERE "page" = ${page}`;
        return (await read(tx, page))!;
      },

      async delete() {
        await tx.pageDraft.delete({ where: { page } });
      },

      publicRevision: () => latestRevisionId(tx, target(page)),
      publish: (content, revision) => PUBLISHERS[page](tx, content, revision),
    });
  }),
};
