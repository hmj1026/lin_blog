import { describe, it, expect, vi, beforeEach } from "vitest";
import { createAnalyticsUseCases } from "@/modules/analytics/application/use-cases";
import type { DeviceType } from "@/modules/analytics/domain";

describe("analytics use cases", () => {
  const analytics = {
    getPostSummary: vi.fn(),
    listPostAnalyticsSummaries: vi.fn(),
    listSourceCounts: vi.fn(),
    findRecentViewEvent: vi.fn(),
    createViewEvent: vi.fn(),
    listPostViewEvents: vi.fn(),
    summarizePostViewEvents: vi.fn(),
  };

  const useCases = createAnalyticsUseCases({ analytics, now: () => new Date("2026-07-18T16:30:00.000Z") });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("listPostViewEvents", () => {
    it("caps pageSize to 100 and normalizes inputs", async () => {
      analytics.listPostViewEvents.mockResolvedValue({ total: 0, events: [] });

      await useCases.listPostViewEvents({
        postId: "p1",
        page: 0,
        pageSize: 999,
        deviceType: "MOBILE" satisfies DeviceType,
        ipMode: "equals",
        ip: " 1.2.3.4 ",
        userAgent: "  Chrome ",
        referer: " google ",
      });

      const call = analytics.listPostViewEvents.mock.calls[0]?.[0];
      expect(call.page).toBe(1);
      expect(call.pageSize).toBe(100);
      expect(call.filter.postId).toBe("p1");
      expect(call.filter.deviceType).toBe("MOBILE");
      expect(call.filter.ip).toEqual({ mode: "equals", value: "1.2.3.4" });
      expect(call.filter.userAgentContains).toBe("Chrome");
      expect(call.filter.refererContains).toBe("google");
    });

    it("請求頁碼超過篩選縮減後的總頁數時，以實際最後一頁重查而非回傳空列表", async () => {
      const event = {
        id: "evt-1",
        postId: "p1",
        viewedAt: new Date("2026-01-01T00:00:00Z"),
        ip: "1.2.3.4",
        userAgent: "Chrome",
        referer: null,
        acceptLanguage: null,
        deviceType: "DESKTOP" as DeviceType,
        fingerprint: "fp",
      };
      analytics.listPostViewEvents
        .mockResolvedValueOnce({ total: 5, events: [] })
        .mockResolvedValueOnce({ total: 5, events: [event] });

      const result = await useCases.listPostViewEvents({ postId: "p1", page: 3, pageSize: 10 });

      expect(analytics.listPostViewEvents).toHaveBeenCalledTimes(2);
      const secondCall = analytics.listPostViewEvents.mock.calls[1]?.[0];
      expect(secondCall.page).toBe(1);
      expect(result).toEqual({ total: 5, events: [event], page: 1, pageSize: 10, totalPages: 1 });
    });

    it("不會為真正的空結果（total 為 0）觸發重查", async () => {
      analytics.listPostViewEvents.mockResolvedValue({ total: 0, events: [] });

      const result = await useCases.listPostViewEvents({ postId: "p1", page: 3, pageSize: 10 });

      expect(analytics.listPostViewEvents).toHaveBeenCalledTimes(1);
      expect(result.events).toEqual([]);
    });
  });

  describe("summarizePostViewEvents", () => {
    const empty = { views: 0, visitors: 0, sources: [], devices: [], days: [] };
    const params = {
      postId: "p1", from: new Date("2026-07-16T16:00:00.000Z"), deviceType: "MOBILE" as const, ipMode: "equals" as const,
      ip: " 1.2.3.4 ", userAgent: " Chrome ", referer: " google ", source: "unrecorded",
    };

    it("摘要與明細使用相同的條件，未記錄來源以空值查詢", async () => {
      analytics.listPostViewEvents.mockResolvedValue({ total: 0, events: [] });
      analytics.summarizePostViewEvents.mockResolvedValue(empty);

      await useCases.listPostViewEvents(params);
      await useCases.summarizePostViewEvents(params);

      const filter = analytics.summarizePostViewEvents.mock.calls[0]?.[0];
      expect(filter).toEqual(analytics.listPostViewEvents.mock.calls[0]?.[0].filter);
      expect(filter).toMatchObject({ source: null, deviceType: "MOBILE", ip: { mode: "equals", value: "1.2.3.4" } });
    });

    it("未記錄來源不併入直接造訪，每日趨勢依台北時間補 0 到今天", async () => {
      analytics.summarizePostViewEvents.mockResolvedValue({
        views: 5, visitors: 4,
        sources: [{ source: "direct", count: 2 }, { source: null, count: 3 }],
        devices: [{ deviceType: "DESKTOP", count: 1 }, { deviceType: "MOBILE", count: 4 }],
        days: [{ date: "2026-07-18", count: 5 }],
      });

      const result = await useCases.summarizePostViewEvents({ postId: "p1", from: params.from });

      expect(result.sources).toEqual([
        { source: "unrecorded", name: "未記錄來源", count: 3 },
        { source: "direct", name: "直接造訪", count: 2 },
      ]);
      expect(result.devices.map(({ deviceType }) => deviceType)).toEqual(["MOBILE", "DESKTOP"]);
      expect(result.days).toEqual([{ date: "2026-07-17", count: 0 }, { date: "2026-07-18", count: 5 }, { date: "2026-07-19", count: 0 }]);
      expect(result.daysTruncated).toBe(false);
    });

    it("自訂期間很長時，趨勢只列最後 90 天", async () => {
      analytics.summarizePostViewEvents.mockResolvedValue(empty);
      const result = await useCases.summarizePostViewEvents({ postId: "p1", from: new Date("2020-01-01T00:00:00.000Z") });
      expect(result.days).toHaveLength(90);
      expect(result.days.at(-1)?.date).toBe("2026-07-19");
      expect(result.daysTruncated).toBe(true);
    });
  });

  describe("listPostAnalyticsSummary", () => {
    it("returns complete database aggregates above the former 5,000-event cap", async () => {
      analytics.listPostAnalyticsSummaries.mockResolvedValue([
        {
          postId: "p1",
          slug: "s1",
          title: "T1",
          views: 6001,
          uniqueCount: 5100,
          previousViews: 3000,
          previousUniqueCount: 2800,
          lastViewedAt: new Date("2026-07-18T12:00:00Z"),
        },
      ]);
      analytics.listSourceCounts.mockResolvedValue([]);

      const result = await useCases.listPostAnalyticsSummary({ days: 7 });

      expect(result[0]).toEqual(expect.objectContaining({ views: 6001, uniqueCount: 5100, previousViews: 3000 }));
      expect(analytics.listPostAnalyticsSummaries).toHaveBeenCalledWith(expect.objectContaining({
        since: expect.any(Date),
        until: expect.any(Date),
        previousSince: expect.any(Date),
        previousUntil: expect.any(Date),
      }));
    });

    it("將分類、標籤與發布期間交給 repository，來源只查同批文章", async () => {
      analytics.listPostAnalyticsSummaries.mockResolvedValue([{ postId: "p1", slug: "s", title: "T", views: 2, uniqueCount: 2, previousViews: 1, previousUniqueCount: 1, lastViewedAt: null }]);
      analytics.listSourceCounts.mockResolvedValue([]);

      await useCases.listPostAnalyticsSummary({ days: 30, categoryId: "cat-1", tagId: "tag-1", publishedFrom: new Date("2026-01-01"), publishedTo: new Date("2026-07-01") });

      expect(analytics.listPostAnalyticsSummaries).toHaveBeenCalledWith(expect.objectContaining({ categoryId: "cat-1", tagId: "tag-1", publishedFrom: expect.any(Date), publishedTo: expect.any(Date) }));
      expect(analytics.listSourceCounts).toHaveBeenCalledWith(expect.objectContaining({ postIds: ["p1"] }));
    });
  });

  describe("recordPostView", () => {
    const validPost = {
      id: "p1",
      slug: "test",
      deletedAt: null,
      status: "PUBLISHED" as const,
    };

    it("ignores preview source", async () => {
      const result = await useCases.recordPostView({
        post: validPost,
        source: "preview",
        ip: "1.2.3.4",
        userAgent: "Chrome",
      });
      expect(result).toEqual({ ignored: true });
      expect(analytics.createViewEvent).not.toHaveBeenCalled();
    });

    it("ignores deleted posts", async () => {
      const result = await useCases.recordPostView({
        post: { ...validPost, deletedAt: new Date() },
        ip: "1.2.3.4",
        userAgent: "Chrome",
      });
      expect(result).toEqual({ ignored: true });
    });

    it("ignores draft posts", async () => {
      const result = await useCases.recordPostView({
        post: { ...validPost, status: "DRAFT" },
        ip: "1.2.3.4",
        userAgent: "Chrome",
      });
      expect(result).toEqual({ ignored: true });
    });

    it("ignores bot user agents", async () => {
      const result = await useCases.recordPostView({
        post: validPost,
        ip: "1.2.3.4",
        userAgent: "Googlebot/2.1",
      });
      expect(result).toEqual({ ignored: true });
    });

    it("ignores recent fingerprint (within 30min)", async () => {
      analytics.findRecentViewEvent.mockResolvedValue({ id: "existing" });
      const result = await useCases.recordPostView({
        post: validPost,
        ip: "1.2.3.4",
        userAgent: "Chrome/100",
      });
      expect(result).toEqual({ ignored: true });
      expect(analytics.createViewEvent).not.toHaveBeenCalled();
    });

    it("creates view event for valid request", async () => {
      analytics.findRecentViewEvent.mockResolvedValue(null);
      analytics.createViewEvent.mockResolvedValue({ id: "new-event" });
      const result = await useCases.recordPostView({
        post: validPost,
        ip: "1.2.3.4",
        userAgent: "Mozilla/5.0 Chrome/100",
        visit: { referrer: "https://www.google.com/search?q=secret", search: "" },
        acceptLanguage: "zh-TW",
      });
      expect(result.ok).toBe(true);
      expect(analytics.createViewEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          postId: "p1",
          slug: "test",
          ip: "1.2.3.4",
          fingerprint: expect.any(String),
          // 查詢字串可能含個人資訊，不保存
          referer: "https://www.google.com/search",
          source: "google",
        })
      );
    });
  });

  it("部署前開啟的頁面沒有送來源時留空，不當成直接造訪", async () => {
    analytics.findRecentViewEvent.mockResolvedValue(null);
    await useCases.recordPostView({
      post: { id: "p1", slug: "test", deletedAt: null, status: "PUBLISHED" }, ip: "1.2.3.4", userAgent: "Mozilla/5.0 Chrome/100",
    });
    expect(analytics.createViewEvent).toHaveBeenCalledWith(expect.objectContaining({ source: null, referer: null }));
  });

  it("來源只列前 10 名，其餘併為其他且總數不變", async () => {
    analytics.listPostAnalyticsSummaries.mockResolvedValue([
      { postId: "p1", slug: "s", title: "T", views: 78, uniqueCount: 78, previousViews: 0, previousUniqueCount: 0, lastViewedAt: null },
    ]);
    analytics.listSourceCounts.mockResolvedValue(Array.from({ length: 12 }, (_, i) => ({ postId: "p1", source: `site-${i}.example`, count: i + 1 })));
    const [{ sources }] = await useCases.listPostAnalyticsSummary({ days: 7 });
    expect(sources).toHaveLength(11);
    expect(sources.at(-1)).toEqual({ source: "others", name: "其他", count: 3 });
    expect(sources.reduce((sum, { count }) => sum + count, 0)).toBe(78);
  });

  describe("getPostSummary", () => {
    it("delegates to repo", async () => {
      analytics.getPostSummary.mockResolvedValue({ views: 100, uniques: 50 });
      const result = await useCases.getPostSummary("p1");
      expect(analytics.getPostSummary).toHaveBeenCalledWith("p1");
      expect(result).toEqual({ views: 100, uniques: 50 });
    });
  });
});
