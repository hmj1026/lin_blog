import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { createTestPrismaClient, truncateAll } from "./helpers/db";
import { resolveTestDatabaseUrl } from "./helpers/test-database-url";

// 只用一條連線，SET TIME ZONE 才會套用到之後的每個查詢；須在載入 @/lib/db 前設定
const url = new URL(resolveTestDatabaseUrl());
url.searchParams.set("connection_limit", "1");
process.env.DATABASE_URL = url.toString();

const { prisma: app } = await import("@/lib/db");
const { analyticsRepositoryPrisma: repo, viewEventsPageQuery, viewEventsSummaryQuery } =
  await import("@/modules/analytics/infrastructure/prisma/analytics.repository.prisma");
const prisma = createTestPrismaClient();

const SINCE = new Date("2026-07-16T16:00:00.000Z");
const UNTIL = new Date("2026-07-18T15:59:59.999Z");

describe("訪客瀏覽明細（資料庫）", () => {
  let postId: string;
  const createPost = async (slug: string) =>
    (await prisma.post.create({ data: { slug, title: slug, excerpt: "", content: "內文", status: "PUBLISHED" } })).id;
  const event = (viewedAt: string, overrides: Partial<Prisma.PostViewEventCreateManyInput> = {}): Prisma.PostViewEventCreateManyInput => ({
    postId, slug: "a", viewedAt: new Date(viewedAt), ip: "203.0.113.7", userAgent: "Chrome", source: "google",
    deviceType: "DESKTOP", fingerprint: "f1", ...overrides,
  });

  // 每個時區都要得到相同結果：欄位存的是不含時區的 UTC 時間
  beforeAll(() => app.$executeRawUnsafe("SET TIME ZONE 'America/New_York'"));
  afterAll(async () => {
    await app.$disconnect();
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    await truncateAll(prisma);
    postId = await createPost("a");
    const otherId = await createPost("b");
    await prisma.postViewEvent.createMany({
      data: [
        // 台北 7/17 00:00 與 23:59:59.999、7/18 00:00 與 23:59:59.999
        event("2026-07-16T16:00:00.000Z"),
        event("2026-07-17T15:59:59.999Z", { source: null, deviceType: "MOBILE", fingerprint: "f2" }),
        event("2026-07-17T16:00:00.000Z", { source: "direct", referer: "https://example.com/a", fingerprint: "f2" }),
        event("2026-07-18T15:59:59.999Z", { source: null, ip: "198.51.100.2", userAgent: "Safari", fingerprint: "f3" }),
        // 期間外、已刪除、其他文章
        event("2026-07-16T15:59:59.999Z"),
        event("2026-07-18T16:00:00.000Z"),
        event("2026-07-17T05:00:00.000Z", { deletedAt: new Date() }),
        event("2026-07-17T05:00:00.000Z", { postId: otherId, slug: "b" }),
      ],
    });
  });

  it("總數、不重複訪客與各組小計正確，舊資料不併入直接造訪，並以台北時間分日", async () => {
    const summary = await repo.summarizePostViewEvents({ postId, since: SINCE, until: UNTIL });
    const sorted = <T>(rows: T[]) => rows.map((row) => JSON.stringify(row)).sort();

    expect(summary).toMatchObject({ views: 4, visitors: 3 });
    expect(sorted(summary.sources)).toEqual(sorted([{ source: "google", count: 1 }, { source: null, count: 2 }, { source: "direct", count: 1 }]));
    expect(sorted(summary.devices)).toEqual(sorted([{ deviceType: "DESKTOP", count: 3 }, { deviceType: "MOBILE", count: 1 }]));
    expect(sorted(summary.days)).toEqual(sorted([{ date: "2026-07-17", count: 2 }, { date: "2026-07-18", count: 2 }]));
  });

  it.each([
    ["不限條件", {}, 4],
    // 期間外的兩筆也算入；已刪除與其他文章的仍排除
    ["不限期間", { since: undefined, until: undefined }, 6],
    ["來源", { source: "google" }, 1],
    ["未記錄來源", { source: null }, 2],
    ["裝置", { deviceType: "MOBILE" as const }, 1],
    ["IP 包含", { ip: { mode: "contains" as const, value: "203.0" } }, 3],
    ["IP 等於", { ip: { mode: "equals" as const, value: "203.0" } }, 0],
    ["User-Agent", { userAgentContains: "Safari" }, 1],
    ["上一頁", { refererContains: "example.com" }, 1],
    ["多項條件", { source: null, deviceType: "DESKTOP" as const }, 1],
  ])("以「%s」篩選時，摘要、筆數與逐筆資料一致", async (_name, conditions, expected) => {
    const filter = { postId, since: SINCE, until: UNTIL, ...conditions };
    const summary = await repo.summarizePostViewEvents(filter);
    const { total, events } = await repo.listPostViewEvents({ filter, page: 1, pageSize: 50 });

    expect([summary.views, total, events.length]).toEqual([expected, expected, expected]);
    for (const group of [summary.sources, summary.devices, summary.days]) {
      expect(group.reduce((sum, { count }) => sum + count, 0)).toBe(expected);
    }
  });

  it("逐筆資料由新到舊分頁，時間與來源原樣讀出", async () => {
    const filter = { postId, since: SINCE, until: UNTIL };
    const { total, events } = await repo.listPostViewEvents({ filter, page: 2, pageSize: 3 });
    expect(total).toBe(4);
    expect(events).toEqual([expect.objectContaining({ viewedAt: SINCE, source: "google", deviceType: "DESKTOP", referer: null })]);
  });

  it("摘要與逐筆查詢都使用文章與時間的索引", async () => {
    const otherId = await createPost("c");
    // 其他文章在同一期間也有大量瀏覽，只靠時間的索引不划算
    await prisma.postViewEvent.createMany({
      data: Array.from({ length: 20_000 }, (_, index) =>
        event(new Date(SINCE.getTime() + (index % 2_880) * 60_000).toISOString(), { postId: otherId, slug: "c", fingerprint: `f${index}` })),
    });
    await prisma.$executeRaw`ANALYZE "PostViewEvent"`;
    const filter = { postId, since: SINCE, until: UNTIL };

    for (const query of [viewEventsSummaryQuery(filter), viewEventsPageQuery({ filter, page: 1, pageSize: 50 })]) {
      const rows = await app.$queryRaw<Array<Record<string, string>>>(Prisma.sql`EXPLAIN ${query}`);
      const plan = rows.map((row) => row["QUERY PLAN"]).join("\n");
      expect(plan).toContain("PostViewEvent_postId_viewedAt_idx");
      expect(plan).not.toContain("Seq Scan");
    }
  });
});
