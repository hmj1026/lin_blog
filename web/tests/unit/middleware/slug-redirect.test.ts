import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy, config } from "@/proxy";
import { loadSlugRedirectSources } from "@/modules/posts";
import { logger } from "@/lib/logger";
import { invalidateSlugRedirects } from "@/lib/slug-redirect-cache";

vi.mock("@/env.auth", () => ({ authEnv: { NEXTAUTH_SECRET: "test" } }));
// 只替換資料庫讀取，組表與查詢用真的
vi.mock("@/modules/posts", async () => ({
  ...(await import("@/modules/posts/domain/slug-redirects")),
  loadSlugRedirectSources: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const load = vi.mocked(loadSlugRedirectSources);
const sources = (slug: string) => ({
  history: [{ resourceType: "POST" as const, slug: "舊", resourceId: "p1" }],
  posts: [{ id: "p1", slug, type: "ARTICLE" as const }],
  categories: [], tags: [], livePostSlugs: [],
});
const open = (path: string, headers: Record<string, string> = {}) => proxy(new NextRequest(`http://localhost${path}`, { headers }));
const OLD = `/blog/${encodeURIComponent("舊")}`;
/** 開啟舊網址後的目的路徑；沒有轉址時為 null。 */
async function target() {
  const location = (await open(OLD)).headers.get("location");
  return location ? decodeURIComponent(new URL(location).pathname) : null;
}

beforeEach(() => {
  vi.clearAllMocks();
  invalidateSlugRedirects();
  load.mockResolvedValue(sources("新"));
});
afterEach(() => vi.useRealTimers());

describe("舊代稱轉址", () => {
  it("60 秒內重複使用同一份對照表", async () => {
    vi.useFakeTimers();
    expect(await target()).toBe("/blog/新");
    vi.advanceTimersByTime(59_000);
    await target();
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2_000);
    await target();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("代稱異動後立即重新讀取", async () => {
    expect(await target()).toBe("/blog/新");
    load.mockResolvedValue(sources("更新"));
    invalidateSlugRedirects();
    expect(await target()).toBe("/blog/更新");
  });

  it("讀取失敗時沿用上一份並記錄，不阻擋頁面", async () => {
    expect(await target()).toBe("/blog/新");
    load.mockRejectedValue(new Error("db down"));
    invalidateSlugRedirects();
    expect(await target()).toBe("/blog/新");
    expect((await open("/blog/other")).status).toBe(200);
    expect(logger.error).toHaveBeenCalledWith("slug_redirect.load_failed", expect.anything());
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("讀取遲遲沒有回應時放行，且查詢結束前不再發出第二個", async () => {
    vi.useFakeTimers();
    let finish: (value: ReturnType<typeof sources>) => void = () => {};
    load.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    /** 開啟頁面並讓逾時的時間過去。 */
    const openAfterTimeout = async () => {
      const response = open("/blog/anything");
      await vi.advanceTimersByTimeAsync(3_000);
      return (await response).status;
    };

    expect(await openAfterTimeout()).toBe(200);
    // 查詢失效前，代稱異動不可讓查詢堆積
    invalidateSlugRedirects();
    expect(await openAfterTimeout()).toBe(200);
    invalidateSlugRedirects();
    expect(await openAfterTimeout()).toBe(200);
    expect(load).toHaveBeenCalledTimes(1);

    // 舊查詢結束後才讀取異動後的資料
    load.mockResolvedValue(sources("更新"));
    finish(sources("舊結果"));
    await vi.advanceTimersByTimeAsync(0);
    expect(await target()).toBe("/blog/更新");
    expect(load).toHaveBeenCalledTimes(2);
  });

  /** 發出一個停住的查詢，等超過 30 秒後讓代稱異動。 */
  async function abandonQuery(hung: Promise<ReturnType<typeof sources>>) {
    vi.useFakeTimers();
    load.mockReturnValueOnce(hung);
    const response = open("/blog/anything");
    await vi.advanceTimersByTimeAsync(3_000);
    expect((await response).status).toBe(200);
    vi.advanceTimersByTime(31_000);
    invalidateSlugRedirects();
    load.mockResolvedValue(sources("更新"));
  }

  it("查詢永不結束時，30 秒後允許新查詢", async () => {
    await abandonQuery(new Promise(() => {}));
    const next = target();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await next).toBe("/blog/更新");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("失效的查詢晚回來時不覆寫較新的結果", async () => {
    let finish: (value: ReturnType<typeof sources>) => void = () => {};
    await abandonQuery(new Promise((resolve) => { finish = resolve; }));
    const next = target();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await next).toBe("/blog/更新");
    finish(sources("舊結果"));
    await vi.advanceTimersByTimeAsync(0);
    expect(await target()).toBe("/blog/更新");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("網址編碼不正確時放行並記錄", async () => {
    expect((await open("/blog/%E0%A4%A")).status).toBe(200);
    expect(logger.warn).toHaveBeenCalledWith("slug_redirect.decode_failed", { code: "URIError" });
  });

  it("轉址不計入 API 限流，其他路徑不讀對照表", async () => {
    const headers = { "x-real-ip": "203.0.113.200" };
    for (let index = 0; index < 101; index++) expect((await open(OLD, headers)).status).toBe(301);
    load.mockClear();
    invalidateSlugRedirects();
    expect((await open("/api/posts", headers)).status).toBe(200);
    await open("/blog");
    expect(load).not.toHaveBeenCalled();
  });

  it("matcher 涵蓋公開內容路徑，文章總覽僅在帶分類時比對", () => {
    expect(config.matcher).toEqual(expect.arrayContaining([
      "/blog/:slug", "/cases/:slug", "/category/:category", "/life/:category", "/tag/:tag",
      { source: "/blog", has: [{ type: "query", key: "category" }] },
    ]));
  });
});
