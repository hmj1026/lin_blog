import { renderToStaticMarkup } from "react-dom/server";
import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import BlogPage from "@/app/(frontend)/blog/page";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

// 測試不在請求範圍內，沒有版型預覽可讀
vi.mock("@/lib/server/draft-preview", () => ({ getPreviewLayout: async () => null }));

const db = createTestPrismaClient();

/** 以網址參數呈現文章總覽。 */
const open = async (category: string) => renderToStaticMarkup(await BlogPage({ searchParams: Promise.resolve({ category }) }));

beforeAll(async () => {
  await truncateAll(db);
  const publish = (slug: string, category: Prisma.CategoryCreateInput) => db.post.create({
    data: { slug, title: `標題 ${slug}`, excerpt: "摘要", content: "內文", status: "PUBLISHED", publishedAt: new Date(), categories: { create: category } },
  });
  await publish("inside", { slug: "strategy", name: "內容策略" });
  await publish("outside", { slug: "design", name: "設計" });
  await publish("retired", { slug: "old", name: "停用", deletedAt: new Date() });
});
afterAll(() => db.$disconnect());

it.each([["slug", "strategy"], ["名稱", "內容策略"]])("文章總覽以分類%s篩選", async (_name, category) => {
  const html = await open(category);
  expect(html).toContain("標題 inside");
  expect(html).not.toContain("標題 outside");
});

it("分類改名後，以 slug 組成的網址仍有效", async () => {
  await db.category.update({ where: { slug: "design" }, data: { name: "視覺設計" } });
  expect(await open("design")).toContain("標題 outside");
});

it.each([["不存在", "missing"], ["已刪除", "old"]])("%s的分類不列出文章", async (_name, category) => {
  const html = await open(category);
  expect(html).not.toContain("標題 ");
  expect(html).toContain("清除篩選");
});
