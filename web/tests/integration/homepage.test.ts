import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { postsUseCases } from "@/modules/posts";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const slugs = (rows: { slug: string }[]) => rows.map((row) => row.slug);

/** 建立已發布的文章，發布時間依呼叫順序遞減。 */
let minutes = 0;
function publish(slug: string, data: object = {}) {
  minutes += 1;
  return prisma.post.create({
    data: { slug, title: slug, excerpt: "摘要", content: "內文", status: "PUBLISHED", publishedAt: new Date(Date.now() - minutes * 60_000), ...data },
  });
}

describe("首頁內容（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("首頁設定與版型互不覆寫", async () => {
    await siteAppearanceUseCases.changeLayout({ layout: "EDITORIAL" });
    const next = { ...DEFAULT_HOMEPAGE, sections: [...DEFAULT_HOMEPAGE.sections].reverse() };
    await siteAppearanceUseCases.updateHomepage(next);
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(next);
    expect(await siteAppearanceUseCases.getLayout()).toBe("EDITORIAL");
    await siteAppearanceUseCases.changeLayout({ layout: "CLASSIC" });
    expect(await siteAppearanceUseCases.getHomepage()).toEqual(next);
  });

  it("不可引用已刪除的圖片", async () => {
    const upload = await prisma.upload.create({
      data: { originalName: "a.png", storageKey: "a.png", mimeType: "image/png", size: 1, deletedAt: new Date() },
    });
    const sections = DEFAULT_HOMEPAGE.sections.map((section) => (section.key === "hero" ? { ...section, image: `/api/files/${upload.id}` } : section));
    await expect(siteAppearanceUseCases.updateHomepage({ ...DEFAULT_HOMEPAGE, sections })).rejects.toThrow("已被刪除");
  });

  it("新分類預設為專業用途", async () => {
    await postsUseCases.createCategory({ slug: "seo", name: "搜尋" });
    expect(await postsUseCases.listActiveCategories({ purpose: "PROFESSIONAL" })).toHaveLength(1);
    expect(await postsUseCases.listActiveCategories({ purpose: "LIFE" })).toHaveLength(0);
  });

  it("專業文章包含未分類、排除生活與案例，並在查詢時補足篇數", async () => {
    const work = await prisma.category.create({ data: { slug: "work", name: "專業" } });
    const life = await prisma.category.create({ data: { slug: "life", name: "生活", purpose: "LIFE" } });
    const retired = await prisma.category.create({ data: { slug: "retired", name: "停用的生活", purpose: "LIFE", deletedAt: new Date() } });
    const inCategories = (...ids: string[]) => ({ categories: { connect: ids.map((id) => ({ id })) } });
    await publish("life-1", inCategories(life.id));
    await publish("both", inCategories(work.id, life.id));
    await publish("case", { type: "CASE", ...inCategories(work.id) });
    await publish("work-1", inCategories(work.id));
    await publish("plain");
    await publish("retired-life", inCategories(retired.id));

    expect(slugs(await postsUseCases.listPublishedPosts({ purpose: "PROFESSIONAL", take: 3 }))).toEqual(["work-1", "plain", "retired-life"]);
    expect(slugs(await postsUseCases.listPublishedPosts({ purpose: "PROFESSIONAL", categoryIds: [work.id] }))).toEqual(["work-1"]);
    expect(slugs(await postsUseCases.listPublishedPosts({ purpose: "LIFE" }))).toEqual(["life-1", "both"]);
    expect(slugs(await postsUseCases.listPublishedPosts())).toHaveLength(5);
  });

  it("精選依指定順序，略過下架的文章", async () => {
    const [a, b, c, draft, future] = await Promise.all([
      publish("a"), publish("b"), publish("c"),
      publish("draft", { status: "DRAFT" }),
      publish("future", { publishedAt: new Date(Date.now() + 86_400_000) }),
    ]);
    await prisma.post.update({ where: { id: b.id }, data: { deletedAt: new Date() } });
    expect(slugs(await postsUseCases.listPublishedPostsByIds([c.id, draft.id, b.id, future.id, a.id]))).toEqual(["c", "a"]);
    expect(await postsUseCases.listPublishedPostsByIds([])).toEqual([]);
  });
});
