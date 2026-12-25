import { badRequest, conflict, notFoundError } from "@/lib/errors";
import type { RevisionContext } from "@/modules/revisions";
import { industryInputErrors, type IndustryInput } from "../domain/industry";
import type { IndustryRepository, SaveIndustryResult } from "./ports";

const MAX_REORDER = 200;

/** 只取可寫入的欄位並去除空白；省略啟用狀態時不帶該欄位，更新不改變原值。 */
function parse(payload: unknown) {
  const { name, slug, enabled } = (payload ?? {}) as Partial<Record<keyof IndustryInput, unknown>>;
  if (typeof name !== "string" || typeof slug !== "string") throw badRequest("請填寫名稱與網址參數");
  const input = { name: name.trim(), slug: slug.trim(), ...(typeof enabled === "boolean" ? { enabled } : {}) };
  const [problem] = Object.values(industryInputErrors(input));
  if (problem) throw badRequest(problem);
  return input;
}

function saved(result: SaveIndustryResult) {
  if (result.status === "duplicate") throw conflict("網址參數已被其他產業（含已刪除的產業）使用");
  if (result.status === "missing") throw notFoundError("產業不存在或已刪除");
  return result.record;
}

export function createIndustryUseCases(deps: { industries: IndustryRepository }) {
  return {
    /** 含已刪除的產業，各附未刪除的案例數。 */
    list: () => deps.industries.list(),
    create: async (payload: unknown) => saved(await deps.industries.create(parse(payload))),
    update: async (id: string, payload: unknown, revision: RevisionContext = { actorId: null }) =>
      saved(await deps.industries.update(id, parse(payload), revision)),
    async remove(id: string) {
      if (!(await deps.industries.setDeleted(id, new Date()))) throw notFoundError("產業不存在或已刪除");
    },
    async restore(id: string) {
      if (!(await deps.industries.setDeleted(id, null))) throw notFoundError("沒有可還原的產業");
    },
    async reorder(ids: unknown) {
      const valid = Array.isArray(ids) && ids.length <= MAX_REORDER && ids.every((id) => typeof id === "string");
      if (!valid) throw badRequest("排序資料格式不正確");
      await deps.industries.reorder(ids as string[]);
    },
  };
}
