import { z } from "zod";
import { badRequest } from "@/lib/errors";
import type { ToolRepository } from "./ports";

const revision = z.number({ error: "修訂號不正確" }).int("修訂號不正確").min(0, "修訂號不正確");
const save = z.object({ content: z.unknown(), revision, publicRevision: revision.optional() });
/** `published` 是畫面以為的上架狀態。 */
const publish = z.object({ revision, confirm: revision.optional(), publicRevision: revision.optional(), published: z.boolean().optional() });
const discard = z.object({ revision });

function parse<T>(schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) throw badRequest("草稿資料或修訂號不正確");
  return result.data;
}

export function createToolsUseCases(repo: ToolRepository) {
  return {
    create: (content: unknown) => repo.create(content, false),
    createCalculatorForImport: (content: unknown) => repo.create(content, true),
    listAdmin: repo.listAdmin, getAdmin: repo.getAdmin,
    unpublish: repo.unpublish, remove: repo.remove,
  };
}
export function createToolDraftUseCases(repo: ToolRepository) {
  return {
    get: repo.get, publicRevision: repo.publicRevision,
    save: (id: string, payload: unknown, editorId: string | null) => repo.save(id, parse(save, payload), editorId),
    discard: (id: string, payload: unknown) => repo.discard(id, parse(discard, payload)),
    publish: (id: string, payload: unknown, actorId: string | null) => repo.publish(id, parse(publish, payload), actorId),
    restore: repo.restore,
  };
}
