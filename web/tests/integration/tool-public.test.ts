import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { toolPublicQueries } from "@/modules/tools";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const db = createTestPrismaClient();
beforeEach(() => truncateAll(db));
afterAll(() => db.$disconnect());

const content = (name: string) => ({ name, summary: "介紹", whenToUse: "", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "", items: [{ id: "one", text: "項目", important: false }] });

it("公開列表依建立時間由舊到新排列，只包含已上架且未刪除的工具", async () => {
  const add = (slug: string, published: boolean, createdAt: string, deletedAt: Date | null = null) => db.tool.create({ data: {
    slug, kind: "CHECKLIST", content: content(slug), published, createdAt: new Date(createdAt), deletedAt,
  } });
  await add("second", true, "2026-01-02T00:00:00Z");
  await add("draft", false, "2026-01-01T00:00:00Z");
  await add("deleted", true, "2026-01-01T00:00:00Z", new Date());
  await add("first", true, "2026-01-01T00:00:00Z");
  expect((await toolPublicQueries.list()).map((tool: { slug: string }) => tool.slug)).toEqual(["first", "second"]);
  expect(await toolPublicQueries.getBySlug("draft")).toBeNull();
  expect(await toolPublicQueries.getBySlug("deleted")).toBeNull();
  expect(await toolPublicQueries.getBySlug("missing")).toBeNull();
});

it("公開列表與單筆只讀公開內容，不含未發布草稿", async () => {
  const tool = await db.tool.create({ data: { slug: "public", kind: "CHECKLIST", content: content("公開內容"), published: true } });
  await db.toolDraft.create({ data: { toolId: tool.id, content: { slug: "private", kind: "CHECKLIST", calculatorKey: null, content: content("草稿秘密") }, baseRevision: 0 } });
  const list = await toolPublicQueries.list();
  const detail = await toolPublicQueries.getBySlug("public");
  expect(detail).toMatchObject({ slug: "public", content: { name: "公開內容" } });
  expect(JSON.stringify([list, detail])).not.toContain("草稿秘密");
  expect(await toolPublicQueries.getBySlug("private")).toBeNull();
});

describe("舊代稱查詢", () => {
  it("指向目前代稱，目標下架或軟刪除後不轉址", async () => {
    const tool = await db.tool.create({ data: { slug: "current", kind: "CHECKLIST", content: content("公開"), published: true } });
    await db.toolSlugHistory.create({ data: { slug: "old", toolId: tool.id } });
    expect(await toolPublicQueries.resolveFormerSlug("old")).toBe("current");
    expect(await toolPublicQueries.resolveFormerSlug("missing")).toBeNull();
    await db.tool.update({ where: { id: tool.id }, data: { published: false } });
    expect(await toolPublicQueries.resolveFormerSlug("old")).toBeNull();
    await db.tool.update({ where: { id: tool.id }, data: { published: true, deletedAt: new Date() } });
    expect(await toolPublicQueries.resolveFormerSlug("old")).toBeNull();
  });
});

it("轉址對照只包含目前公開的工具", async () => {
  const published = await db.tool.create({ data: { slug: "visible", kind: "CHECKLIST", content: content("公開"), published: true } });
  const draft = await db.tool.create({ data: { slug: "hidden", kind: "CHECKLIST", content: content("未公開"), published: false } });
  await db.toolSlugHistory.createMany({ data: [{ slug: "old-visible", toolId: published.id }, { slug: "old-hidden", toolId: draft.id }] });
  expect(await toolPublicQueries.listFormerSlugs()).toEqual([{ slug: "old-visible", tool: { slug: "visible" } }]);
});
