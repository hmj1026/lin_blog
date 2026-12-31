import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { POST_CHANGE_LABELS } from "@/modules/posts/domain/post-change-labels";

const schema = readFileSync(path.resolve(__dirname, "../../../prisma/schema.prisma"), "utf8");

const models = new Set([...schema.matchAll(/^model (\w+) \{/gm)].map(([, name]) => name));

/** 模型的所有欄位與型別，只排除關聯；型別不列舉，才不會漏掉新的純量或 enum。 */
function columnsOf(model: string): Record<string, string> {
  const body = schema.match(new RegExp(`^model ${model} \\{\\n([\\s\\S]*?)\\n\\}`, "m"))?.[1] ?? "";
  return Object.fromEntries([...body.matchAll(/^\s+(\w+)\s+((\w+)(?:\([^)]*\))?(?:\?|\[\])?)(?=\s|$)/gm)]
    .filter(([, , , type]) => !models.has(type))
    .map(([, name, type]) => [name!, type!]));
}

/** 不是由編輯者修改內容產生，或不隨變更發布的 `Post` 欄位。 */
const NOT_EDITABLE = ["id", "status", "featured", "authorId", "publishBlockedReason", "deletedAt", "createdAt", "updatedAt"];
/** 草稿本身的狀態。 */
const DRAFT_STATE = ["postId", "revision", "basePublicUpdatedAt", "editorId", "createdAt", "updatedAt"];

const without = (columns: Record<string, string>, names: string[]) =>
  Object.fromEntries(Object.entries(columns).filter(([name]) => !names.includes(name)));

describe("未發布變更的欄位", () => {
  const editable = { ...without(columnsOf("Post"), NOT_EDITABLE), categoryIds: "String[]", tagIds: "String[]" };

  it("與 Post 可編輯的欄位及型別一致；新增文章欄位時須一起加入，否則發布會遺漏", () => {
    expect(Object.keys(editable).length).toBeGreaterThan(15);
    expect(without(columnsOf("PostDraft"), DRAFT_STATE)).toEqual(editable);
  });

  it("每個欄位都有活動紀錄使用的名稱", () => {
    expect(Object.keys(POST_CHANGE_LABELS).sort()).toEqual(Object.keys(editable).sort());
  });
});
