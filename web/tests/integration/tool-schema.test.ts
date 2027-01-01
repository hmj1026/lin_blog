import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestPrismaClient, truncateAll } from "./helpers/db";

const prisma = createTestPrismaClient();

describe("工具資料表", () => {
  beforeEach(() => truncateAll(prisma));
  afterAll(() => prisma.$disconnect());

  it("寫入並讀回工具的所有欄位", async () => {
    const publishedAt = new Date("2027-01-01T00:00:00.000Z");
    const deletedAt = new Date("2027-01-02T00:00:00.000Z");
    const content = { name: "廣告預算", defaults: { budget: 100 } };
    const created = await prisma.tool.create({
      data: { slug: "ad-budget", kind: "CALCULATOR", calculatorKey: "ad-budget", published: true, content, publishedAt, deletedAt },
    });

    expect(await prisma.tool.findUniqueOrThrow({ where: { id: created.id } })).toEqual({
      id: created.id, slug: "ad-budget", kind: "CALCULATOR", calculatorKey: "ad-budget",
      published: true, content, publishedAt, deletedAt, createdAt: created.createdAt, updatedAt: created.updatedAt,
    });
    expect(created.id).toBeTruthy();
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toBeInstanceOf(Date);
  });

  it("工具代稱不可重複", async () => {
    await prisma.tool.create({ data: { slug: "same", kind: "CHECKLIST", content: {} } });
    await expect(prisma.tool.create({ data: { slug: "same", kind: "PROMPTS", content: {} } }))
      .rejects.toMatchObject({ code: "P2002" });
  });

  it("試算器代號不可重複，但允許多筆空值", async () => {
    await prisma.tool.create({ data: { slug: "first", kind: "CHECKLIST", calculatorKey: null, content: {} } });
    await prisma.tool.create({ data: { slug: "second", kind: "PROMPTS", calculatorKey: null, content: {} } });
    await prisma.tool.create({ data: { slug: "third", kind: "CALCULATOR", calculatorKey: "ad-budget", content: {} } });
    await expect(prisma.tool.create({ data: { slug: "fourth", kind: "CALCULATOR", calculatorKey: "ad-budget", content: {} } }))
      .rejects.toMatchObject({ code: "P2002" });
    expect(await prisma.tool.count({ where: { calculatorKey: null } })).toBe(2);
  });

  it("草稿與舊代稱必須指向存在的工具", async () => {
    await expect(prisma.toolDraft.create({ data: { toolId: "missing", content: {}, baseRevision: 0 } }))
      .rejects.toMatchObject({ code: "P2003" });
    await expect(prisma.toolSlugHistory.create({ data: { slug: "old", toolId: "missing" } }))
      .rejects.toMatchObject({ code: "P2003" });

    const tool = await prisma.tool.create({ data: { slug: "current", kind: "CHECKLIST", content: {} } });
    const draft = await prisma.toolDraft.create({ data: { toolId: tool.id, content: { slug: "new" }, baseRevision: 0 } });
    const history = await prisma.toolSlugHistory.create({ data: { slug: "old", toolId: tool.id } });
    expect(draft).toMatchObject({ toolId: tool.id, content: { slug: "new" } });
    expect(history).toMatchObject({ slug: "old", toolId: tool.id, createdAt: expect.any(Date) });
  });

  it("草稿重建時自動取得更大的修訂號", async () => {
    const tool = await prisma.tool.create({ data: { slug: "draft", kind: "CHECKLIST", content: {} } });
    const first = await prisma.toolDraft.create({ data: { toolId: tool.id, content: {}, baseRevision: 0 } });
    await prisma.toolDraft.delete({ where: { toolId: tool.id } });
    const second = await prisma.toolDraft.create({ data: { toolId: tool.id, content: {}, baseRevision: 0 } });

    expect(second.revision).toBeGreaterThan(first.revision);
  });
});
