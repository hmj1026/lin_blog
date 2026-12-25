import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getEditorialHome } from "@/lib/server/editorial-home";
import { postsUseCases } from "@/modules/posts";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE, type HomeSection } from "@/modules/site-appearance/domain/homepage";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const HOUR = 3_600_000;

/** 建立已發布的文章；order 越小越新。 */
function publish(slug: string, order: number, data: object = {}) {
  return prisma.post.create({
    data: { slug, title: slug, excerpt: "摘要", content: "內文", status: "PUBLISHED", publishedAt: new Date(Date.now() - order * HOUR), ...data },
  });
}

/** 儲存指定區塊的覆寫後讀取首頁。 */
async function home(patches: Partial<Record<HomeSection["key"], Partial<HomeSection>>>) {
  await siteAppearanceUseCases.updateHomepage({
    ...DEFAULT_HOMEPAGE,
    sections: DEFAULT_HOMEPAGE.sections.map((section) => ({ ...section, ...patches[section.key] })),
  });
  const { sections } = await getEditorialHome();
  const find = (key: HomeSection["key"]) => sections.find((section) => section.key === key);
  return {
    featured: find("featured")?.posts.map((post) => post.title) ?? [],
    latest: find("latest")?.posts.map((post) => post.title) ?? [],
    topics: find("topics")?.topics.map((topic) => topic.label) ?? [],
  };
}

describe("首頁文章與知識主題（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  /** a 到 f 由新到舊。 */
  async function six() {
    const posts = [];
    for (const [order, slug] of ["a", "b", "c", "d", "e", "f"].entries()) posts.push(await publish(slug, order + 1));
    return posts;
  }

  it("最新文章排除顯示中的精選，篇數不減少", async () => {
    const [a, , c] = await six();
    const result = await home({ featured: { postIds: [c.id, a.id] }, latest: { count: 4 } });
    expect(result.featured).toEqual(["c", "a"]);
    expect(result.latest).toEqual(["b", "d", "e", "f"]);
  });

  it.each([
    ["關閉排除", { latest: { count: 3, excludeFeatured: false } }],
    ["精選區未顯示", { featured: { enabled: false }, latest: { count: 3 } }],
  ])("%s時最新文章不排除精選", async (_name, patches) => {
    const [a] = await six();
    const result = await home({ ...patches, featured: { postIds: [a.id], ...("featured" in patches ? patches.featured : {}) } });
    expect(result.latest).toEqual(["a", "b", "c"]);
  });

  it("精選已下架時不佔位，也不影響最新文章", async () => {
    const [a, b] = await six();
    await prisma.post.update({ where: { id: a.id }, data: { status: "DRAFT" } });
    const result = await home({ featured: { postIds: [a.id, b.id] }, latest: { count: 3 } });
    expect(result.featured).toEqual(["b"]);
    expect(result.latest).toEqual(["c", "d", "e"]);
  });

  it("發布時間相同的文章固定以識別碼排序", async () => {
    const publishedAt = new Date(Date.now() - HOUR);
    for (const id of ["ctie00000002", "ctie00000001", "ctie00000003"]) await publish(id, 1, { id, publishedAt });
    for (let attempt = 0; attempt < 3; attempt++) {
      expect((await home({})).latest).toEqual(["ctie00000003", "ctie00000002", "ctie00000001"]);
      await prisma.post.update({ where: { id: "ctie00000003" }, data: { excerpt: `改動 ${attempt}` } });
    }
  });

  it.each(["PROFESSIONAL", "LIFE"] as const)("%s 分類只列有該用途公開文章的分類", async (purpose) => {
    const category = (name: string) => prisma.category.create({ data: { slug: name, name, purpose } });
    const [shown, draft] = [await category("有文章"), await category("只有草稿")];
    await category("沒有文章");
    await publish("p1", 1, { categories: { connect: [{ id: shown.id }] } });
    await publish("p2", 2, { status: "DRAFT", categories: { connect: [{ id: draft.id }] } });

    const listed = await postsUseCases.listActiveCategories({ purpose, withPublicPosts: true });
    expect(listed.map((item) => item.name)).toEqual(["有文章"]);
    expect(await postsUseCases.listActiveCategories({ purpose })).toHaveLength(3);
  });

  it("知識主題只列有公開專業文章的分類", async () => {
    const category = (name: string, data: object = {}) => prisma.category.create({ data: { slug: name, name, ...data } });
    const [shown, draft, scheduled, cases, deleted, lifeOnly, empty] = await Promise.all(
      ["有文章", "只有草稿", "只有排程", "只有案例", "只有已刪除", "只有生活文章", "沒有文章"].map((name) => category(name)),
    );
    const life = await category("日常", { purpose: "LIFE" });
    const inCategories = (...ids: string[]) => ({ categories: { connect: ids.map((id) => ({ id })) } });
    await publish("p1", 1, inCategories(shown.id));
    await publish("p2", 2, { status: "DRAFT", ...inCategories(draft.id) });
    await publish("p3", -24, inCategories(scheduled.id));
    await publish("p4", 3, { type: "CASE", ...inCategories(cases.id) });
    await publish("p5", 4, { deletedAt: new Date(), ...inCategories(deleted.id) });
    await publish("p6", 5, inCategories(lifeOnly.id, life.id));

    expect((await home({})).topics).toEqual(["有文章"]);
    // 後台指定的分類同樣要有公開文章
    expect((await home({ topics: { categoryIds: [empty.id, shown.id] } })).topics).toEqual(["有文章"]);
  });
});
