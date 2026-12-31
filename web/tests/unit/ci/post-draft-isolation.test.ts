import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SRC } from "./api-routes";

/** 可以讀寫未發布變更的檔案。公開讀取的檔案不可加入；兩個內頁只在確認可預覽後讀取。 */
const ALLOWED = [
  "app/(frontend)/blog/[slug]/page.tsx",
  "app/(frontend)/cases/[slug]/page.tsx",
  "app/api/posts/[id]/draft/publish/route.ts",
  "app/api/posts/[id]/draft/route.ts",
  "app/api/posts/[id]/versions/[versionId]/route.ts",
  "app/api/posts/[id]/withdraw/route.ts",
  "app/api/posts/batch/route.ts",
  "components/admin/post-editor-page.tsx",
  "lib/server-queries.ts",
  "modules/media/infrastructure/prisma/media-reference.repository.prisma.ts",
  "modules/posts/index.ts",
  "modules/posts/infrastructure/prisma/post-draft.repository.prisma.ts",
  "modules/posts/infrastructure/prisma/post.repository.prisma.ts",
];
/** Prisma 的模型與關聯名稱、raw SQL 的資料表名稱，以及讀寫草稿的 use case、repository 與查詢；驗證規則不讀資料，不算。 */
const TOUCHES_DRAFT = /\b(?:postDraft(?:UseCases|Repository\w*|Quer\w*)?|pendingDraft|getPreviewPost)\b|"PostDraft"/;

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

  it.each(["blog", "cases"])("%s 內頁只在確認可預覽後讀取未發布的變更", (section) => {
    const page = readFileSync(path.join(SRC, `app/(frontend)/${section}/[slug]/page.tsx`), "utf8");
    expect(page.match(/getPreviewPost/g)).toHaveLength(1);
    expect(page).toMatch(/allowDraft\s*\?\s*await postsQueries\.getPreviewPost\(/);
  });

  it("文章 repository 只在後台列表標示有無變更，以及匯入下架前檢查，不加進公開查詢共用的欄位", () => {
    const source = readFileSync(path.join(SRC, "modules/posts/infrastructure/prisma/post.repository.prisma.ts"), "utf8");
    expect(source.match(/\bpostDraft\b.*/g)).toEqual([expect.stringMatching(/^postDraft\.findUnique\(.*select: \{ postId: true \}/)]);
    expect(source.match(/const \w+ = .*pendingDraft.*/g)).toEqual([expect.stringMatching(/^const adminListSelect = .*pendingDraft: \{ select: \{ postId: true \} \}/)]);
    expect(source.match(/adminListSelect/g)).toHaveLength(2);
    expect(source.match(/\bpendingDraft\b/g)).toHaveLength(4);
  });

  it("驗證規則不算讀取", () => expect(TOUCHES_DRAFT.test("postDraftContentSchema.parse(input)")).toBe(false));
});
