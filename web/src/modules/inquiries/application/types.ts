import { z } from "zod";
import { badRequest, conflict, notFoundError } from "@/lib/errors";
import { typeInputErrors } from "../domain/inquiry";
import { INQUIRY_FIELD_GROUPS } from "../domain/inquiry-fields";
import type { InquiryTypeRepository, SaveTypeResult } from "./ports";

const typeSchema = z.object({
  name: z.string(), slug: z.string(), hint: z.string(), enabled: z.boolean(),
  // 更新前就開著的後台頁面不會送出，不可因此清掉原本的設定
  fieldGroup: z.enum(INQUIRY_FIELD_GROUPS).optional(),
});
const orderSchema = z.array(z.string()).min(1).max(200);

const missing = () => notFoundError("找不到這個邀約類型");

function parseType(input: unknown) {
  const parsed = typeSchema.safeParse(input);
  if (!parsed.success) throw badRequest("邀約類型欄位不完整");
  const [error] = Object.values(typeInputErrors(parsed.data));
  if (error) throw badRequest(error);
  const { name, slug, hint, enabled, fieldGroup } = parsed.data;
  return { name: name.trim(), slug: slug.trim(), hint: hint.trim() || null, enabled, ...(fieldGroup ? { fieldGroup } : {}) };
}

function savedRecord(result: SaveTypeResult) {
  if (result.status === "duplicate") throw conflict("網址參數已被使用（含已刪除的類型）");
  if (result.status === "missing") throw missing();
  return result.record;
}

export function createInquiryTypeManagement(deps: { types: InquiryTypeRepository; now: () => Date }) {
  return {
    /** 含已刪除的類型，供後台清單與篩選使用。 */
    list: () => deps.types.list(),

    async create(input: unknown) {
      const data = parseType(input);
      const sortOrder = Math.max(0, ...(await deps.types.list()).map((type) => type.sortOrder)) + 10;
      return savedRecord(await deps.types.create({ ...data, sortOrder }));
    },

    async update(id: string, input: unknown) {
      return savedRecord(await deps.types.update(id, parseType(input)));
    },

    async remove(id: string) {
      if (!(await deps.types.setDeleted(id, deps.now()))) throw missing();
    },

    async restore(id: string) {
      if (!(await deps.types.setDeleted(id, null))) throw missing();
    },

    /** `ids` 是未刪除類型的完整新順序。 */
    async reorder(ids: unknown) {
      const parsed = orderSchema.safeParse(ids);
      const active = (await deps.types.list()).filter((type) => !type.deletedAt).map((type) => type.id);
      const matches = parsed.success && parsed.data.length === active.length
        && new Set(parsed.data).size === active.length && parsed.data.every((id) => active.includes(id));
      if (!matches) throw badRequest("清單已變動，請重新整理後再排序");
      await deps.types.reorder(parsed.data);
    },
  };
}
