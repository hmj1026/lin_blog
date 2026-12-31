import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SRC } from "./api-routes";

/** 可以接觸未發布變更資料表的檔案；公開讀取的檔案不可加入。 */
const ALLOWED = [
  "app/api/posts/[id]/draft/publish/route.ts",
  "app/api/posts/[id]/draft/route.ts",
  "modules/media/infrastructure/prisma/media-reference.repository.prisma.ts",
  "modules/posts/index.ts",
  "modules/posts/infrastructure/prisma/post-draft.repository.prisma.ts",
];
/** Prisma 的模型與關聯名稱、raw SQL 的資料表名稱，以及讀寫草稿的 use case、repository 與查詢；驗證規則不讀資料，不算。 */
const TOUCHES_DRAFT = /\b(?:postDraft(?:UseCases|Repository\w*|Quer\w*)?|pendingDraft)\b|"PostDraft"/;

describe("未發布的變更不進入公開讀取", () => {
  it("只有列出的檔案讀寫未發布的變更", () => {
    const touching = readdirSync(SRC, { recursive: true, encoding: "utf8" })
      .map((file) => file.split(path.sep).join("/"))
      .filter((file) => /\.tsx?$/.test(file) && TOUCHES_DRAFT.test(readFileSync(path.join(SRC, file), "utf8")));

    expect(touching.sort(), "公開頁與公開 API 不可讀取未發布的變更，也不可加進文章的查詢（ADR-0012）；確定只供後台使用才加入 ALLOWED").toEqual(ALLOWED);
  });

  it.each([
    "prisma.postDraft.findMany()",
    "select: { ...postListItemSelect, pendingDraft: true }",
    'tx.$queryRaw`SELECT * FROM "PostDraft"`',
    "const draft = await postDraftUseCases.get(post.id);",
    'import { postDraftRepositoryPrisma } from "@/modules/posts/infrastructure/prisma/post-draft.repository.prisma";',
    "const draft = await postDraftQueries.get(post.id);",
  ])("擋下 %s", (code) => expect(TOUCHES_DRAFT.test(code)).toBe(true));

  it("驗證規則不算讀取", () => expect(TOUCHES_DRAFT.test("postDraftContentSchema.parse(input)")).toBe(false));
});
