import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { uniqueConflictFields } from "@/lib/prisma-errors";
import { ApiException, PublicContentChanged, badRequest, conflict, notFoundError } from "@/lib/errors";
import { lockMediaReferencesShared } from "@/lib/media-reference-lock";
import { latestRevisionId, lockRevisions, recordToolVersion, withRevision } from "@/modules/revisions/record";
import type { ToolRepository } from "../../application/ports";
import { ToolPublishError } from "../../domain/errors";
import { toolPublishProblems } from "../../domain/publish-check";
import type { Tool } from "../../domain/tool";
import { assertToolMedia, parseTool } from "./write-tool";

const target = (id: string) => ({ resource: "tool" as const, id });
const stale = () => new ApiException("草稿已被其他人修改、發布或捨棄", 412);
const json = (value: object) => value as Prisma.InputJsonValue;
const snapshot = (row: { slug: string; content: Prisma.JsonValue }) => ({ slug: row.slug, content: row.content });
const data = (row: { slug: string; kind: string; calculatorKey: string | null; content: Prisma.JsonValue }) => ({
  slug: row.slug, kind: row.kind, calculatorKey: row.calculatorKey, content: row.content,
});
const convert = (error: unknown, slug: string): never => {
  if ((error as { code?: string })?.code === "P2002") {
    const fields = uniqueConflictFields((error as { meta?: unknown }).meta);
    if (fields.includes("calculatorKey")) throw conflict("試算器代號已被其他工具使用");
    throw conflict(`網址代稱「${slug}」已被其他項目（含已刪除的項目）使用`);
  }
  throw error;
};

async function locked<T>(
  id: string, slug: string, run: (tx: Prisma.TransactionClient, row: Awaited<ReturnType<typeof read>>) => Promise<T>,
): Promise<T> {
  try {
    return await prisma.$transaction(async (tx) => {
      await lockMediaReferencesShared(tx);
      await tx.$queryRaw`SELECT "id" FROM "Tool" WHERE "id" = ${id} FOR UPDATE`;
      const row = await read(tx, id);
      await lockRevisions(tx, target(id));
      return run(tx, row);
    });
  } catch (error) {
    throw convert(error, slug);
  }
}
async function read(tx: Prisma.TransactionClient, id: string) {
  const row = await tx.tool.findFirst({ where: { id, deletedAt: null } });
  if (!row) throw notFoundError("工具不存在或已刪除");
  return row;
}
async function write(
  tx: Prisma.TransactionClient, id: string, old: Awaited<ReturnType<typeof read>>, value: Tool,
  actorId: string | null, kind: "UPDATE" | "RESTORE" = "UPDATE", published = old.published,
) {
  await assertToolMedia(tx, value);
  const beforeRevision = await latestRevisionId(tx, target(id));
  try {
    await withRevision(tx, { ...target(id), actorId, kind }, async () => snapshot(await read(tx, id)), async () => {
      await tx.tool.update({
        where: { id },
        data: { slug: value.slug, content: json(value.content), published, publishedAt: published ? old.publishedAt ?? new Date() : old.publishedAt },
      });
      await tx.toolSlugHistory.deleteMany({ where: { slug: value.slug } });
      if (old.slug !== value.slug && old.publishedAt) {
        await tx.toolSlugHistory.upsert({
          where: { slug: old.slug }, create: { slug: old.slug, toolId: id }, update: { toolId: id },
        });
      }
    });
  } catch (error) {
    throw convert(error, value.slug);
  }
  if (old.published !== published && await latestRevisionId(tx, target(id)) === beforeRevision) {
    await recordToolVersion(tx, id, snapshot(old), actorId, kind);
  }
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

export const toolRepositoryPrisma: ToolRepository = {
  async create(input: unknown, calculator: boolean) {
    const value = parseTool(input);
    if ((value.kind === "CALCULATOR") !== calculator) throw badRequest("工具類型不正確");
    try {
      return await prisma.$transaction(async (tx) => {
        await lockMediaReferencesShared(tx);
        await assertToolMedia(tx, value);
        const row = await tx.tool.create({ data: { ...value, content: json(value.content) } });
        await tx.toolSlugHistory.deleteMany({ where: { slug: value.slug } });
        return row;
      });
    } catch (error) {
      throw convert(error, value.slug);
    }
  },
  listAdmin: () => prisma.tool.findMany({
    where: { deletedAt: null }, include: { draft: { select: { toolId: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  }).then((rows) => rows.map(({ draft, ...row }) => ({ ...row, hasPendingChanges: !!draft }))),
  getAdmin: (id: string) => prisma.tool.findFirst({
    where: { id, deletedAt: null }, include: { draft: { select: { toolId: true } } },
  }).then((row) => row ? { ...row, hasPendingChanges: !!row.draft } : null),
  async get(id: string) {
    const draft = await prisma.toolDraft.findFirst({ where: { toolId: id, tool: { deletedAt: null } } });
    return draft ? { ...draft, editorName: await editorName(prisma, draft.editorId) } : null;
  },
  publicRevision: (id: string) => latestRevisionId(prisma, target(id)),
  async save(id: string, input: { content: unknown; revision: number; publicRevision?: number }, actorId: string | null) {
    const value = parseTool(input.content);
    return locked(id, value.slug, async (tx, row) => {
      assertIdentity(row, value);
      const draft = await tx.toolDraft.findUnique({ where: { toolId: id } });
      if ((draft?.revision ?? 0) !== input.revision) throw stale();
      if (!draft && input.publicRevision === undefined) throw badRequest("請提供公開版本");
      const latest = await latestRevisionId(tx, target(id));
      if (!row.published) {
        if (input.publicRevision !== latest) throw new PublicContentChanged(latest);
        await write(tx, id, row, value, actorId);
        return { content: value, revision: 0, baseRevision: await latestRevisionId(tx, target(id)), restored: false, editorName: await editorName(tx, actorId), updatedAt: (await read(tx, id)).updatedAt };
      }
      await assertToolMedia(tx, value);
      const baseRevision = draft ? Math.min(draft.baseRevision, input.publicRevision ?? draft.baseRevision) : input.publicRevision ?? latest;
      await tx.toolDraft.upsert({
        where: { toolId: id },
        create: { toolId: id, content: json(value), baseRevision, editorId: actorId },
        update: { content: json(value), baseRevision, editorId: actorId },
      });
      await tx.$executeRaw`UPDATE "ToolDraft" SET "revision" = nextval(pg_get_serial_sequence('"ToolDraft"', 'revision')) WHERE "toolId" = ${id}`;
      const saved = await tx.toolDraft.findUniqueOrThrow({ where: { toolId: id } });
      return { ...saved, editorName: await editorName(tx, saved.editorId) };
    });
  },
  async discard(id: string, input: { revision: number }) {
    return locked(id, "", async (tx) => {
      const draft = await tx.toolDraft.findUnique({ where: { toolId: id } });
      if ((draft?.revision ?? 0) !== input.revision) throw stale();
      if (!draft) throw notFoundError("沒有未發布的草稿");
      await tx.toolDraft.delete({ where: { toolId: id } });
    });
  },
  async publish(id: string, input: { revision: number; confirm?: number; publicRevision?: number }, actorId: string | null) {
    return locked(id, "", async (tx, row) => {
      const draft = await tx.toolDraft.findUnique({ where: { toolId: id } });
      if ((draft?.revision ?? 0) !== input.revision) throw stale();
      if (row.published && !draft) throw notFoundError("沒有未發布的草稿");
      const value = parseTool(draft ? draft.content : data(row));
      assertIdentity(row, value);
      const problems = toolPublishProblems(value);
      if (problems.length) throw new ToolPublishError(problems);
      const latest = await latestRevisionId(tx, target(id));
      if (!draft && input.publicRevision === undefined) throw badRequest("請提供公開版本");
      if ((draft ? draft.baseRevision : input.publicRevision) !== latest && input.confirm !== latest) throw new PublicContentChanged(latest);
      await write(tx, id, row, value, actorId, draft?.restored ? "RESTORE" : "UPDATE", true);
      if (draft) await tx.toolDraft.delete({ where: { toolId: id } });
      return { publicRevision: await latestRevisionId(tx, target(id)) };
    });
  },
  async unpublish(id: string, actorId: string | null) {
    return locked(id, "", async (tx, row) => {
      if (!row.published) return { slug: row.slug };
      const draft = await tx.toolDraft.findUnique({ where: { toolId: id } });
      const latestBefore = await latestRevisionId(tx, target(id));
      const draftValue = draft?.content;
      const draftObject = draftValue && typeof draftValue === "object" && !Array.isArray(draftValue) ? draftValue : null;
      const candidate = draftObject && typeof draftObject.slug === "string" ? draftObject.slug : row.slug;
      // 含已刪除：軟刪除的工具仍占用代稱。
      const occupied = candidate !== row.slug && await tx.tool.findUnique({ where: { slug: candidate }, select: { id: true } });
      const slug = occupied ? row.slug : candidate;
      const content = draftObject && "content" in draftObject ? draftObject.content : row.content;
      await withRevision(tx, { ...target(id), actorId, kind: "UPDATE" }, async () => snapshot(await read(tx, id)), async () => {
        try {
          await tx.tool.update({ where: { id }, data: { slug, content: content as Prisma.InputJsonValue, published: false } });
        } catch (error) {
          throw convert(error, slug);
        }
        await tx.toolSlugHistory.deleteMany({ where: { slug } });
        if (slug !== row.slug && row.publishedAt) {
          await tx.toolSlugHistory.upsert({ where: { slug: row.slug }, create: { slug: row.slug, toolId: id }, update: { toolId: id } });
        }
      });
      if (await latestRevisionId(tx, target(id)) === latestBefore) await recordToolVersion(tx, id, snapshot(row), actorId, "UPDATE");
      if (draft) await tx.toolDraft.delete({ where: { toolId: id } });
      return { slug };
    });
  },
  async remove(id: string) {
    return locked(id, "", async (tx, row) => {
      if (row.kind === "CALCULATOR") throw badRequest("互動工具不可刪除");
      await tx.tool.update({ where: { id }, data: { deletedAt: new Date() } });
    });
  },
  async restore(
    id: string, payload: { slug: string; content: unknown },
    options: { revision: number; replace: boolean; editorId: string | null },
  ) {
    return locked(id, payload.slug, async (tx, row) => {
      const value = parseTool({ ...payload, kind: row.kind, calculatorKey: row.calculatorKey });
      const draft = await tx.toolDraft.findUnique({ where: { toolId: id } });
      if ((draft?.revision ?? 0) !== options.revision) throw stale();
      if (draft && !options.replace) throw new ApiException("現有的未發布草稿會被取代，請確認後再還原", 428);
      if (!row.published) return write(tx, id, row, value, options.editorId, "RESTORE");
      await assertToolMedia(tx, value);
      const baseRevision = await latestRevisionId(tx, target(id));
      await tx.toolDraft.upsert({
        where: { toolId: id },
        create: { toolId: id, content: json(value), baseRevision, restored: true, editorId: options.editorId },
        update: { content: json(value), baseRevision, restored: true, editorId: options.editorId },
      });
      await tx.$executeRaw`UPDATE "ToolDraft" SET "revision" = nextval(pg_get_serial_sequence('"ToolDraft"', 'revision')) WHERE "toolId" = ${id}`;
    });
  },
};
