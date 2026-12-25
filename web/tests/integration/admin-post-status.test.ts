import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { UNCATEGORIZED_CATEGORY } from "@/modules/posts/client";
import { postRepositoryPrisma } from "@/modules/posts/infrastructure/prisma/post.repository.prisma";

const HOUR = 3_600_000;

describe("後台文章的狀態篩選", () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = createTestPrismaClient();
    await truncateAll(prisma);
    const base = { excerpt: "摘要", content: "<p>內容</p>" };
    const past = new Date(Date.now() - HOUR);
    const future = new Date(Date.now() + HOUR);
    await prisma.post.createMany({ data: [
      { ...base, slug: "draft", title: "草稿", status: "DRAFT", publishedAt: future },
      { ...base, slug: "public", title: "公開", status: "PUBLISHED", publishedAt: past },
      { ...base, slug: "no-time", title: "沒有時間", status: "PUBLISHED", publishedAt: null },
      { ...base, slug: "future", title: "未來", status: "PUBLISHED", publishedAt: future },
      { ...base, slug: "scheduled", title: "排程", status: "SCHEDULED", publishedAt: future },
      { ...base, slug: "overdue", title: "排程被擋下", status: "SCHEDULED", publishedAt: past },
    ] });
  });
  afterAll(async () => prisma.$disconnect());

  const slugs = async (params: { status?: "DRAFT" | "PUBLISHED" | "SCHEDULED"; query?: string; categoryId?: string }) => {
    const { data, pagination } = await postRepositoryPrisma.listForAdmin({ deleted: false, sort: "title-asc", page: 1, pageSize: 20, ...params });
    expect(pagination.total).toBe(data.length);
    return data.map((post) => post.slug).sort();
  };

  it("未來時間的已發佈文章列在已排程", async () => {
    expect(await slugs({ status: "SCHEDULED" })).toEqual(["future", "overdue", "scheduled"]);
    expect(await slugs({ status: "PUBLISHED" })).toEqual(["no-time", "public"]);
    expect(await slugs({ status: "DRAFT" })).toEqual(["draft"]);
    expect(await slugs({})).toHaveLength(6);
  });

  it("狀態可與搜尋條件併用", async () => {
    expect(await slugs({ status: "SCHEDULED", query: "未來" })).toEqual(["future"]);
    expect(await slugs({ status: "PUBLISHED", query: "未來" })).toEqual([]);
  });

  it("已發佈且未分類的篇數與儀表板提醒相同", async () => {
    const listed = await slugs({ status: "PUBLISHED", categoryId: UNCATEGORIZED_CATEGORY });
    expect(listed).toHaveLength(await postRepositoryPrisma.countPublishedUncategorized());
  });
});
