import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getV9Home, type V9Block } from "@/lib/server/storefront-v9";
import { pageDraftUseCases } from "@/modules/page-drafts";
import { siteAppearanceUseCases } from "@/modules/site-appearance";
import { DEFAULT_HOMEPAGE, type Homepage } from "@/modules/site-appearance/domain/homepage";
import { defaultArrangement } from "@/modules/site-appearance/domain/layout-content";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();
const HOUR = 3_600_000;

/** 建立已發布的文章；order 越小越新。 */
const post = (slug: string, order: number, data: object = {}) => prisma.post.create({
  data: { slug, title: slug, excerpt: "摘要", content: "內文", status: "PUBLISHED", publishedAt: new Date(Date.now() - order * HOUR), ...data },
});

async function publishFeatured(postIds: string[]) {
  const content: Homepage = {
    ...DEFAULT_HOMEPAGE, layout: "V9", arrangements: { V9: defaultArrangement("V9") },
    sectionExtras: { services: { eyebrow: "", title: "服務", description: "", links: [], serviceIds: [] } },
    sections: DEFAULT_HOMEPAGE.sections.map((section) => (section.key === "featured" ? { ...section, postIds } : section)),
  };
  const { revision } = await pageDraftUseCases.save("homepage", { content, revision: 0 }, "actor");
  await pageDraftUseCases.publish("homepage", { revision }, "actor");
}

async function shown() {
  const { blocks } = await getV9Home();
  const content = blocks.find((block): block is Extract<V9Block, { key: "content" }> => block.key === "content");
  return { lead: content?.lead.map(({ title }) => title) ?? [], latest: content?.latest.map(({ title }) => title) ?? [] };
}

describe("V9 精選補位（資料庫）", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("第二篇改回草稿時由最新文章補上，重新發布後回到原位，不改寫選取", async () => {
    const posts = [];
    for (const [index, slug] of ["n1", "n2", "n3", "n4", "n5", "n6", "a", "b", "c"].entries()) posts.push(await post(slug, index + 1));
    const [a, b, c] = posts.slice(6);
    await publishFeatured([a.id, b.id, c.id]);
    expect(await shown()).toEqual({ lead: ["a", "b", "c"], latest: ["n1", "n2", "n3", "n4"] });

    await prisma.post.update({ where: { id: b.id }, data: { status: "DRAFT" } });
    expect(await shown()).toEqual({ lead: ["a", "n1", "c"], latest: ["n2", "n3", "n4", "n5"] });
    const { sections } = await siteAppearanceUseCases.getHomepage();
    expect(sections.find(({ key }) => key === "featured")?.postIds).toEqual([a.id, b.id, c.id]);

    await prisma.post.update({ where: { id: b.id }, data: { status: "PUBLISHED" } });
    expect((await shown()).lead).toEqual(["a", "b", "c"]);
  });

  it("補位與最新文章都不含生活、已刪除、排程中與草稿文章，也不含案例", async () => {
    const life = await prisma.category.create({ data: { slug: "daily", name: "日常", purpose: "LIFE" } });
    await post("生活", 1, { categories: { connect: { id: life.id } } });
    await post("已刪除", 1, { deletedAt: new Date() });
    await post("排程", -1);
    await post("草稿", 1, { status: "DRAFT" });
    await post("案例", 1, { type: "CASE" });
    await post("一般甲", 2);
    await post("一般乙", 3);
    await publishFeatured([]);
    expect(await shown()).toEqual({ lead: ["一般甲", "一般乙"], latest: [] });
  });
});
