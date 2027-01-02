import { afterAll, beforeEach, expect, it } from "vitest";
import { toolPublicQueries, toolsUseCases } from "@/modules/tools";
import { toolPublishProblems } from "@/modules/tools/domain/publish-check";
import { parseTool } from "@/modules/tools/infrastructure/prisma/write-tool";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { seedCalculators } from "./helpers/tools";

const db = createTestPrismaClient();
beforeEach(() => truncateAll(db));
afterAll(() => db.$disconnect());

const rows = () => db.tool.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });

it("空資料庫升級後有兩筆未上架的試算器，內容通過檢查，訪客看不到", async () => {
  await seedCalculators(db);

  const tools = await rows();
  expect(tools.map(({ slug, calculatorKey, kind, published, publishedAt, deletedAt }) => ({ slug, calculatorKey, kind, published, publishedAt, deletedAt }))).toEqual(
    ["ad-budget", "ad-performance"].map((key) => ({ slug: key, calculatorKey: key, kind: "CALCULATOR", published: false, publishedAt: null, deletedAt: null })),
  );
  expect(tools.map((tool) => tool.content)).toEqual([
    {
      name: "廣告預算試算器", summary: "輸入想要的成交數，反推需要多少預算。", whenToUse: "準備投廣告，但不知道一個月該抓多少錢。",
      next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "",
      defaults: { deals: 20, closeRate: 25, inquiryRate: 3, costPerClick: 12, grossProfitPerDeal: 3000 },
    },
    {
      name: "廣告成效計算機", summary: "用毛利率算出損益兩平，看廣告有沒有賺錢。", whenToUse: "廣告有帶來訂單，想確認扣掉廣告費後有沒有賺。",
      next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "",
      defaults: { adSpend: 30000, revenue: 120000, grossMarginRate: 45 },
    },
  ]);
  for (const { slug, kind, calculatorKey, content } of tools) {
    expect(toolPublishProblems(parseTool({ slug, kind, calculatorKey, content }))).toEqual([]);
  }
  expect((await toolsUseCases.listAdmin()).map((tool) => tool.slug)).toEqual(["ad-budget", "ad-performance"]);
  expect(await toolPublicQueries.list()).toEqual([]);
  expect(await toolPublicQueries.getBySlug("ad-budget")).toBeNull();
});

it.each([
  ["代稱", { slug: "ad-budget", kind: "CHECKLIST", calculatorKey: null }],
  ["試算器代號", { slug: "my-budget", kind: "CALCULATOR", calculatorKey: "ad-budget" }],
])("已有同%s的資料時升級不失敗、不覆蓋，另一筆照常建立", async (_, data) => {
  const own = await db.tool.create({ data: { ...data, content: { name: "站長的內容" }, published: true } });

  await seedCalculators(db);
  await seedCalculators(db);

  expect(await db.tool.findUniqueOrThrow({ where: { id: own.id } })).toEqual(own);
  expect((await rows()).map((tool) => tool.slug).sort()).toEqual([data.slug, "ad-performance"].sort());
});
