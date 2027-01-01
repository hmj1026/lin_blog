import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { uniqueConflictFields } from "@/lib/prisma-errors";
import { ApiException, PUBLISH_STATE_CHANGED_CODE, PublicContentChanged, badRequest, conflict, notFoundError } from "@/lib/errors";
import { lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { latestRevisionId, lockRevisions, recordToolVersion, withRevision } from "@/modules/revisions/record";
import type { ToolRepository } from "../../application/ports";
import { draftFields } from "../../domain/describe";
import { ToolPublishError, ToolValidationError } from "../../domain/errors";
import { toolPublishProblems } from "../../domain/publish-check";
import { toolSlugError } from "../../domain/slug";
import type { Tool } from "../../domain/tool";
import { assertToolMedia, parseTool } from "./write-tool";

const target = (id: string) => ({ resource: "tool" as const, id });
const stale = () => new ApiException("草稿已被其他人修改、發布或捨棄", 412);
const json = (value: object) => value as Prisma.InputJsonValue;
const snapshot = (row: { slug: string; content: Prisma.JsonValue }) => ({ slug: row.slug, content: row.content });
const data = (row: { slug: string; kind: string; calculatorKey: string | null; content: Prisma.JsonValue }) => ({
  slug: row.slug, kind: row.kind, calculatorKey: row.calculatorKey, content: row.content,
});
const slugTaken = (slug: string) => `網址代稱「${slug}」已被其他項目（含已刪除的項目）使用`;
const conflictFields = (error: unknown) => (error as { code?: string })?.code === "P2002"
  ? uniqueConflictFields((error as { meta?: unknown }).meta)
  : null;

async function locked<T>(
  id: string, run: (tx: Prisma.TransactionClient, row: Awaited<ReturnType<typeof read>>) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await lockMediaReferencesShared(tx);
    await tx.$queryRaw`SELECT "id" FROM "Tool" WHERE "id" = ${id} FOR UPDATE`;
    const row = await read(tx, id);
    await lockRevisions(tx, target(id));
    return run(tx, row);
  });
}
async function read(tx: Prisma.TransactionClient, id: string) {
  const row = await tx.tool.findFirst({ where: { id, deletedAt: null } });
  if (!row) throw notFoundError("工具不存在或已刪除");
  return row;
}
function assertIdentity(row: Awaited<ReturnType<typeof read>>, value: Tool) {
  if (row.kind !== value.kind || row.calculatorKey !== value.calculatorKey) throw badRequest("工具類型與試算器代號不可更改");
}
async function editorName(client: Prisma.TransactionClient, editorId: string | null) {
  if (!editorId) return null;
  // 含已刪除：仍顯示最後編輯者的名稱。
  const editor = await client.user.findUnique({ where: { id: editorId }, select: { name: true, email: true } });
  return editor?.name || editor?.email || null;
}

async function writeDraft(
  tx: Prisma.TransactionClient, id: string, value: Tool,
  fields: { baseRevision: number; editorId: string | null; restored?: boolean },
) {
  await assertToolMedia(tx, value);
  await tx.toolDraft.upsert({
    where: { toolId: id },
    create: { toolId: id, content: json(value), ...fields },
    update: { content: json(value), ...fields },
  });
  await tx.$executeRaw`UPDATE "ToolDraft" SET "revision" = nextval(pg_get_serial_sequence('"ToolDraft"', 'revision')) WHERE "toolId" = ${id}`;
  const saved = await tx.toolDraft.findUniqueOrThrow({ where: { toolId: id } });
  return { ...saved, editorName: await editorName(tx, saved.editorId) };
}

/** 上架或發布時寫入公開資料；曾公開過的舊代稱才留下轉址。 */
async function writePublic(
  tx: Prisma.TransactionClient, old: Awaited<ReturnType<typeof read>>, value: Tool,
  actorId: string | null, kind: "UPDATE" | "RESTORE",
) {
  const { id } = old;
  await assertToolMedia(tx, value);
  const beforeRevision = await latestRevisionId(tx, target(id));
  try {
    await withRevision(tx, { ...target(id), actorId, kind }, async () => snapshot(await read(tx, id)), async () => {
      await tx.tool.update({
        where: { id },
        data: { slug: value.slug, content: json(value.content), published: true, publishedAt: old.publishedAt ?? new Date() },
      });
      await tx.toolSlugHistory.deleteMany({ where: { slug: value.slug } });
      if (old.slug !== value.slug && old.publishedAt) {
        await tx.toolSlugHistory.upsert({
          where: { slug: old.slug }, create: { slug: old.slug, toolId: id }, update: { toolId: id },
        });
      }
    });
  } catch (error) {
    // 檢查後才被其他交易占用
    if (conflictFields(error)) throw new ToolPublishError([{ field: "slug", message: slugTaken(value.slug) }]);
    throw error;
  }
  if (!old.published && await latestRevisionId(tx, target(id)) === beforeRevision) {
    await recordToolVersion(tx, id, snapshot(old), actorId, kind);
  }
}

/** 後台看到的工具：有草稿時顯示草稿內容，公開中的代稱另列。 */
function adminView<Row extends { slug: string; content: Prisma.JsonValue }>(
  { draft, ...row }: Row & { draft: { content: Prisma.JsonValue } | null },
) {
  const { slug = row.slug, content = row.content } = draftFields(draft?.content);
  return { ...row, slug, content: content as Prisma.JsonValue, publicSlug: row.slug, hasPendingChanges: !!draft };
}
const withDraft = { draft: { select: { content: true } } } as const;

export const toolRepositoryPrisma: ToolRepository = {
  async create(input: unknown, calculator: boolean) {
    const value = parseTool(input);
    if ((value.kind === "CALCULATOR") !== calculator) throw badRequest("工具類型不正確");
    const slugError = toolSlugError(value.slug);
    if (slugError) throw new ToolValidationError("slug", slugError);
    try {
      return await prisma.$transaction(async (tx) => {
        await lockMediaReferencesShared(tx);
        await assertToolMedia(tx, value);
        // 建立時不動舊代稱紀錄：尚未公開，原本的轉址要留到上架
        return tx.tool.create({ data: { ...value, content: json(value.content) } });
      });
    } catch (error) {
      const fields = conflictFields(error);
      if (!fields) throw error;
      throw conflict(fields.includes("calculatorKey") ? "試算器代號已被其他工具使用" : slugTaken(value.slug));
    }
  },
  listAdmin: () => prisma.tool.findMany({
    where: { deletedAt: null }, include: withDraft, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  }).then((rows) => rows.map(adminView)),
  getAdmin: (id: string) => prisma.tool.findFirst({ where: { id, deletedAt: null }, include: withDraft })
    .then((row) => row ? adminView(row) : null),
  async get(id: string) {
    const draft = await prisma.toolDraft.findFirst({ where: { toolId: id, tool: { deletedAt: null } } });
    return draft ? { ...draft, editorName: await editorName(prisma, draft.editorId) } : null;
  },
  publicRevision: (id: string) => latestRevisionId(prisma, target(id)),
  async save(id: string, input: { content: unknown; revision: number; publicRevision?: number }, actorId: string | null) {
    const value = parseTool(input.content);
    return locked(id, async (tx, row) => {
      assertIdentity(row, value);
      const draft = await tx.toolDraft.findUnique({ where: { toolId: id } });
      if ((draft?.revision ?? 0) !== input.revision) throw stale();
      if (!draft && input.publicRevision === undefined) throw badRequest("請提供公開版本");
      const baseRevision = Math.min(draft?.baseRevision ?? Infinity, input.publicRevision ?? Infinity);
      return writeDraft(tx, id, value, { baseRevision, editorId: actorId });
    });
  },
  async discard(id: string, input: { revision: number }) {
    return locked(id, async (tx) => {
      const draft = await tx.toolDraft.findUnique({ where: { toolId: id } });
      if ((draft?.revision ?? 0) !== input.revision) throw stale();
      if (!draft) throw notFoundError("沒有未發布的草稿");
      await tx.toolDraft.delete({ where: { toolId: id } });
    });
  },
  async publish(id: string, input: { revision: number; confirm?: number; publicRevision?: number; published?: boolean }, actorId: string | null) {
    return locked(id, async (tx, row) => {
      // 舊分頁按「發布更新」不可把別人剛下架的工具重新上架
      if (input.published !== undefined && input.published !== row.published) {
        throw new ApiException(`工具已被${row.published ? "上架" : "下架"}，這次沒有發布`, 412, PUBLISH_STATE_CHANGED_CODE);
      }
      const draft = await tx.toolDraft.findUnique({ where: { toolId: id } });
      if ((draft?.revision ?? 0) !== input.revision) throw stale();
      if (row.published && !draft) throw notFoundError("沒有未發布的草稿");
      const value = parseTool(draft ? draft.content : data(row));
      assertIdentity(row, value);
      const problems = toolPublishProblems(value);
      if (problems.length) {
        // 含已刪除：軟刪除的工具仍占用代稱。只有代稱重複時由唯一限制擋下
        const owner = await tx.tool.findUnique({ where: { slug: value.slug }, select: { id: true } });
        throw new ToolPublishError(owner && owner.id !== id ? toolPublishProblems(value, slugTaken(value.slug)) : problems);
      }
      const latest = await latestRevisionId(tx, target(id));
      if (draft) {
        if (draft.baseRevision !== latest && input.confirm !== latest) throw new PublicContentChanged(latest);
      } else {
        if (input.publicRevision === undefined) throw badRequest("請提供公開版本");
        // 沒有草稿時上架的是工具資料：版本過期代表畫面上不是它，確認版本號也不能略過
        if (input.publicRevision !== latest) throw new ApiException("公開內容已更新，請載入最新後再上架", 412);
      }
      await writePublic(tx, row, value, actorId, draft?.restored ? "RESTORE" : "UPDATE");
      if (draft) await tx.toolDraft.delete({ where: { toolId: id } });
      return { publicRevision: await latestRevisionId(tx, target(id)) };
    });
  },
  async unpublish(id: string) {
    return locked(id, async (tx, row) => {
      if (row.published) await tx.tool.update({ where: { id }, data: { published: false } });
    });
  },
  async remove(id: string) {
    return locked(id, async (tx, row) => {
      if (row.kind === "CALCULATOR") throw badRequest("互動工具不可刪除");
      await tx.tool.update({ where: { id }, data: { deletedAt: new Date() } });
    });
  },
  async restore(
    id: string, payload: { slug: string; content: unknown },
    options: { revision: number; replace: boolean; editorId: string | null },
  ) {
    return locked(id, async (tx, row) => {
      const value = parseTool({ ...payload, kind: row.kind, calculatorKey: row.calculatorKey });
      const draft = await tx.toolDraft.findUnique({ where: { toolId: id } });
      if ((draft?.revision ?? 0) !== options.revision) throw stale();
      if (draft && !options.replace) throw new ApiException("現有的未發布草稿會被取代，請確認後再還原", 428);
      const baseRevision = await latestRevisionId(tx, target(id));
      await writeDraft(tx, id, value, { baseRevision, restored: true, editorId: options.editorId });
    });
  },
};
