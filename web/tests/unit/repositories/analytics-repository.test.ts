import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/db";
import { DeviceType } from "@/modules/analytics/domain";

// Mock Prisma
vi.mock("@/lib/db", () => ({
  prisma: {
    post: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    postViewEvent: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    $queryRaw: vi.fn(),
  },
}));

// Import after mock
import { analyticsRepositoryPrisma } from "@/modules/analytics/infrastructure/prisma/analytics.repository.prisma";

describe("analyticsRepositoryPrisma", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const mockPost = {
    id: "post-1",
    slug: "post-1-slug",
    title: "Post 1",
    deletedAt: null,
  };

  const mockEvent = {
    id: "evt-1",
    postId: "post-1",
    slug: "post-1-slug",
    ip: "127.0.0.1",
    deviceType: "DESKTOP" as DeviceType,
    viewedAt: new Date(),
  };

  describe("getPostSummary", () => {
    it("returns post summary", async () => {
      (prisma.post.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(mockPost);
      const result = await analyticsRepositoryPrisma.getPostSummary("post-1");
      expect(result).toEqual(mockPost);
    });
  });

  describe("listPostAnalyticsSummaries", () => {
    it("maps complete database aggregates without an event cap", async () => {
      (prisma.$queryRaw as ReturnType<typeof vi.fn>).mockResolvedValue([
        {
          postId: "post-1",
          slug: "post-1-slug",
          title: "Post 1",
          views: BigInt(6001),
          uniqueCount: BigInt(5100),
          previousViews: BigInt(3000),
          previousUniqueCount: BigInt(2800),
          lastViewedAt: new Date("2026-07-18T10:00:00Z"),
        },
      ]);

      const result = await analyticsRepositoryPrisma.listPostAnalyticsSummaries({
        since: new Date("2026-07-12T16:00:00Z"),
        until: new Date("2026-07-19T16:00:00Z"),
        previousSince: new Date("2026-07-05T16:00:00Z"),
        previousUntil: new Date("2026-07-12T16:00:00Z"),
      });

      expect(result[0]).toEqual(expect.objectContaining({ views: 6001, uniqueCount: 5100 }));
    });

    it("以文章關聯先收斂分類、標籤與發布期間", async () => {
      (prisma.post.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: "post-1" }]);
      (prisma.$queryRaw as ReturnType<typeof vi.fn>).mockResolvedValue([]);

      await analyticsRepositoryPrisma.listPostAnalyticsSummaries({
        since: new Date("2026-07-01"), until: new Date("2026-08-01"), previousSince: new Date("2026-06-01"), previousUntil: new Date("2026-07-01"),
        categoryId: "cat-1", tagId: "tag-1", publishedFrom: new Date("2026-01-01"), publishedTo: new Date("2026-07-01"),
      });

      expect(prisma.post.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({ categories: { some: { id: "cat-1" } }, tags: { some: { id: "tag-1" } }, publishedAt: { gte: expect.any(Date), lte: expect.any(Date) } }),
        select: { id: true },
      });
    });
  });

  describe("summarizePostViewEvents", () => {
    it("把一次查詢的各組小計拆成總數、來源、裝置與日期", async () => {
      const row = { source: null, deviceType: null, day: null, visitors: 1 };
      (prisma.$queryRaw as ReturnType<typeof vi.fn>).mockResolvedValue([
        { ...row, dimension: "total", views: 3, visitors: 2 },
        { ...row, dimension: "source", views: 1 },
        { ...row, dimension: "source", source: "direct", views: 2 },
        { ...row, dimension: "device", deviceType: "MOBILE", views: 3 },
        { ...row, dimension: "day", day: "2026-07-18", views: 3 },
      ]);

      expect(await analyticsRepositoryPrisma.summarizePostViewEvents({ postId: "post-1" })).toEqual({
        views: 3,
        visitors: 2,
        sources: [{ source: null, count: 1 }, { source: "direct", count: 2 }],
        devices: [{ deviceType: "MOBILE", count: 3 }],
        days: [{ date: "2026-07-18", count: 3 }],
      });
    });
  });

  describe("createViewEvent", () => {
    it("creates event", async () => {
      (prisma.postViewEvent.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "evt-1" });
      const result = await analyticsRepositoryPrisma.createViewEvent({
        postId: "post-1",
        slug: "slug",
        ip: "ip",
        userAgent: "ua",
        deviceType: "DESKTOP",
        fingerprint: "fp",
      });
      expect(result.id).toBe("evt-1");
    });
  });
});
