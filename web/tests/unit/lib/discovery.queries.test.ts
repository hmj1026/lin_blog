import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    cache: (fn: (...args: unknown[]) => unknown) => {
      const store = new Map<string, unknown>();
      return (...args: unknown[]) => {
        const key = args.length ? JSON.stringify(args) : "__no-args__";
        if (store.has(key)) return store.get(key);
        const result = fn(...args);
        store.set(key, result);
        return result;
      };
    },
  };
});

const logError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/logger", () => ({ logger: { error: logError } }));

const mockDiscoveryUseCases = {
  searchPublicPosts: vi.fn(),
  listPopularPosts: vi.fn(),
  listLatestPosts: vi.fn(),
};

vi.mock("@/modules/discovery", () => ({
  discoveryUseCases: mockDiscoveryUseCases,
}));

const publicSummary = Object.freeze({
  type: "ARTICLE" as const,
  slug: "hello-world",
  title: "Hello World",
  excerpt: "excerpt",
  coverImage: null,
  publishedAt: "2026-01-01T00:00:00.000Z",
  category: null,
});

describe("discoveryQueries", () => {
  beforeEach(() => {
    vi.resetModules();
    logError.mockReset();
    mockDiscoveryUseCases.searchPublicPosts.mockReset();
    mockDiscoveryUseCases.listPopularPosts.mockReset();
    mockDiscoveryUseCases.listLatestPosts.mockReset();
  });

  describe("searchPublicPosts", () => {
    it("returns a generalized error result instead of throwing when the use case fails", async () => {
      mockDiscoveryUseCases.searchPublicPosts.mockRejectedValue(new Error("db unavailable"));
      const { discoveryQueries } = await import("@/lib/server-queries");

      const result = await discoveryQueries.searchPublicPosts({ query: "hello" });

      expect(result).toEqual({ kind: "error", query: "hello" });
      // 搜尋字詞由訪客輸入，不寫入日誌
      expect(logError).toHaveBeenCalledWith("discovery.search_failed", { code: "QUERY_FAILED" });
    });

    it("deduplicates identical search params within a request", async () => {
      mockDiscoveryUseCases.searchPublicPosts.mockResolvedValue({
        kind: "results",
        query: "hello",
        page: 1,
        pageSize: 10,
        total: 0,
        items: [],
      });
      const { discoveryQueries } = await import("@/lib/server-queries");

      await discoveryQueries.searchPublicPosts({ query: "hello", page: 1 });
      await discoveryQueries.searchPublicPosts({ page: 1, query: "hello" });

      expect(mockDiscoveryUseCases.searchPublicPosts).toHaveBeenCalledTimes(1);
    });
  });

  describe.each([
    ["listPopularPosts", "discovery.popular_posts_failed"],
    ["listLatestPosts", "discovery.latest_posts_failed"],
  ] as const)("%s", (method, errorEvent) => {
    it("成功時回傳 ok: true 與查詢結果", async () => {
      mockDiscoveryUseCases[method].mockResolvedValue([publicSummary]);
      const { discoveryQueries } = await import("@/lib/server-queries");

      const result = await discoveryQueries[method]();

      expect(result).toEqual({ ok: true, items: [publicSummary] });
    });

    it("失敗時回傳泛化空結果並記錄錯誤事件", async () => {
      mockDiscoveryUseCases[method].mockRejectedValue(new Error("db unavailable"));
      const { discoveryQueries } = await import("@/lib/server-queries");

      const result = await discoveryQueries[method]();

      expect(result).toEqual({ ok: false, items: [] });
      expect(logError).toHaveBeenCalledWith(errorEvent, { code: "QUERY_FAILED" });
    });
  });
});
