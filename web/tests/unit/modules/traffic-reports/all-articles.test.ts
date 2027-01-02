import { describe, expect, it } from "vitest";
import { DEFAULT_ADVICE_RULES } from "@/modules/traffic-reports/domain/advice";
import { analyzeAllArticles, buildAllArticlesCsv, filterAndSortAllArticles, UNCATEGORIZED_KEY, type AllArticleInput } from "@/modules/traffic-reports/domain/all-articles";
import type { SessionRow } from "@/modules/traffic-reports/domain/report";

const now = new Date("2026-07-01T00:00:00Z");
const period = { startDate: "2026-06-01", endDate: "2026-06-30", previousStartDate: "2026-05-01", previousEndDate: "2026-05-31" };
const category = { id: "a", name: "甲", slug: "alpha" };
const article = (id: string, extra: Partial<AllArticleInput> = {}): AllArticleInput => ({ id, type: "ARTICLE", slug: id, title: id, formerSlugs: [], coverImage: "cover", caseCoverImage: null, seoDescription: "描述", publishedAt: new Date("2026-01-01T16:30:00Z"), updatedAt: now, categories: [], ...extra });
const session = (slug: string, count: number, date = "2026-06-15", engaged = count, seconds = count * 10): SessionRow => ({ date, landingPage: `/blog/${slug}`, channel: "Organic Search", sourceMedium: "google / organic", device: "desktop", sessions: count, engagedSessions: engaged, engagementSeconds: seconds, keyEvents: count / 2 });
const analyze = (overrides: Partial<Parameters<typeof analyzeAllArticles>[0]> = {}) => analyzeAllArticles({
  articles: [article("one", { formerSlugs: ["old", "two"], categories: [category, { id: "b", name: "乙", slug: "beta" }] }), article("two", { type: "CASE", categories: [category] }), article("three")],
  sessions: { period, rows: [session("one", 4, undefined, 2, 40), session("old", 4, undefined, 2, 80), session("two", 2), session("one", 10, "2026-05-15")] },
  search: [{ page: "https://example.com/blog/one", clicks: 1, impressions: 100, position: 2 }, { page: "https://example.com/blog/old", clicks: 1, impressions: 100, position: 4 }, { page: "https://example.com/cases/two", clicks: 20, impressions: 100, position: 10 }], rules: DEFAULT_ADVICE_RULES, siteUrl: "https://example.com/", now, ...overrides,
});

describe("全部文章分析", () => {
  it("合併舊代稱並依工作階段與曝光加權", () => {
    const result = analyze();
    expect(result.rows[0]).toMatchObject({ sessions: 8, previousSessions: 10, sessionsDelta: -2, engagementRate: 0.5, averageSeconds: 15, impressions: 200, position: 3 });
    expect(result.rows[1].sessions).toBe(2);
    expect(result.summary).toMatchObject({ totalArticles: 3, sessions: 10, previousSessions: 10, engagementRate: 0.6, averageSeconds: 14, averageSessions: 10 / 3, impressions: 300, clicks: 22, position: 16 / 3 });
    expect(result.byType.map((group) => [group.key, group.count])).toEqual([["ARTICLE", 2], ["CASE", 1]]);
    expect(result.byCategory.map((group) => [group.key, group.count, group.sessions])).toEqual([["a", 2, 10], ["b", 1, 8], [UNCATEGORIZED_KEY, 1, 0]]);
    expect(result.todoCounts).toEqual({ declining: 1, "low-ctr": 1, "missing-meta": 0, stale: 0, "no-sessions": 1 });
  });
  it("現用代稱優先，重複網址只計一次", () => {
    const result = analyze({ articles: [article("one", { formerSlugs: ["two", "old", "old"] }), article("two")], sessions: { period, rows: [session("two", 5)] }, search: [{ page: "https://example.com/blog/two", clicks: 3, impressions: 10, position: 1 }, { page: "https://example.com/blog/old", clicks: 2, impressions: 20, position: 2 }] });
    expect(result.rows.map((row) => [row.sessions, row.impressions])).toEqual([[0, 20], [5, 10]]);
  });
  it("檢查下滑、封面、描述與過期邊界", () => {
    const exact = new Date(now.getTime() - 180 * 86_400_000);
    const result = analyze({ articles: [article("one", { coverImage: null, seoDescription: "  ", updatedAt: exact }), article("two", { type: "CASE", caseCoverImage: "case", coverImage: null, updatedAt: new Date(exact.getTime() - 1) }), article("three")], sessions: { period, rows: [session("one", 8), session("one", 10, "2026-05-15"), session("two", 7), session("two", 9, "2026-05-15")] }, search: [] });
    expect(result.rows[0].issues).toEqual(["declining", "missing-meta"]);
    expect(result.rows[1].issues).toEqual(["stale"]);
    expect(result.rows[2].issues).toEqual(["no-sessions"]);
  });
  it("點擊率等於門檻時不列入待處理", () => {
    const data = { articles: [article("one"), article("two")], search: [{ page: "https://example.com/blog/one", clicks: 8, impressions: 200, position: 1 }, { page: "https://example.com/blog/two", clicks: 7, impressions: 100, position: 1 }] };
    expect(analyze(data).rows[0].issues).not.toContain("low-ctr");
    expect(analyze({ ...data, rules: { ...DEFAULT_ADVICE_RULES, clickRateRatio: 80.01 } }).rows[0].issues).toContain("low-ctr");
  });
  it.each(["sessions", "search"] as const)("%s 無法讀取時保留 null", (source) => {
    const result = analyze({ [source]: null });
    const fields = source === "sessions" ? ["sessions", "previousSessions", "sessionsDelta", "sessionsChangeRate", "engagementRate", "averageSeconds", "keyEvents", "averageSessions"] : ["impressions", "clicks", "ctr", "position"];
    for (const item of [...result.rows, result.summary, ...result.byType, ...result.byCategory]) for (const field of fields) expect(item).toHaveProperty(field, null);
    expect(result.todoCounts[source === "sessions" ? "declining" : "low-ctr"]).toBeNull();
    if (source === "sessions") { expect(result.todoCounts["no-sessions"]).toBeNull(); expect(result.byCategory[0].count).toBe(2); }
    expect(buildAllArticlesCsv(result.rows, result).rows[0][source === "sessions" ? 6 : 14]).toBe("無法讀取");
  });
  it("零資料的比率為 null，CSV 使用台北日期", () => {
    const result = analyze({ sessions: { period, rows: [] }, search: [] });
    expect(result.rows[0]).toMatchObject({ sessions: 0, previousSessions: 0, sessionsChangeRate: null, engagementRate: null, averageSeconds: null, impressions: 0, ctr: null, position: null });
    const csv = buildAllArticlesCsv(result.rows, result);
    expect(csv.rows[0][4]).toBe("2026-01-02"); expect(csv.rows[0][9]).toBe("—"); expect(csv.rows[0][16]).toBe("—");
  });
  it("篩選與排序不改動原陣列，空值固定排最後", () => {
    const rows = analyze().rows;
    expect(filterAndSortAllArticles(rows, { q: " ONE " }).map((row) => row.id)).toEqual(["one"]);
    expect(filterAndSortAllArticles(rows, { type: "CASE" }).map((row) => row.id)).toEqual(["two"]);
    expect(filterAndSortAllArticles(rows, { category: "alpha" }).map((row) => row.id)).toEqual(["one", "two"]);
    expect(filterAndSortAllArticles(rows, { category: UNCATEGORIZED_KEY, issue: "no-sessions" }).map((row) => row.id)).toEqual(["three"]);
    expect(filterAndSortAllArticles(rows, { sort: "position", ascending: true }).map((row) => row.id)).toEqual(["one", "two", "three"]);
    expect(filterAndSortAllArticles(rows, { sort: "position" }).map((row) => row.id)).toEqual(["two", "one", "three"]);
    expect(rows.map((row) => row.id)).toEqual(["one", "two", "three"]);
  });
  it("案例可使用一般封面，文章不使用案例封面", () => {
    const result = analyze({ articles: [article("one", { type: "CASE", coverImage: "cover", caseCoverImage: null }), article("two", { coverImage: null, caseCoverImage: "case" }), article("three", { type: "CASE", coverImage: null, caseCoverImage: null })], sessions: null, search: null });
    expect(result.rows.map((row) => row.missingCover)).toEqual([false, true, true]);
    expect(result.todoCounts["missing-meta"]).toBe(2);
  });
  it("空文章集合的平均值為 null，仍保留兩個類型", () => {
    const result = analyze({ articles: [], sessions: { period, rows: [] }, search: [] });
    expect(result.summary).toMatchObject({ totalArticles: 0, sessions: 0, averageSessions: null, impressions: 0, ctr: null, position: null });
    expect(result.byType.map((group) => group.count)).toEqual([0, 0]);
    expect(result.byCategory).toEqual([]);
  });
  it("依更新日期及數值排序，也可依分類代碼篩選", () => {
    const rows = analyze().rows.map((row, index) => ({ ...row, updatedAt: new Date(now.getTime() + index) }));
    expect(filterAndSortAllArticles(rows, { sort: "updatedAt" }).map((row) => row.id)).toEqual(["three", "two", "one"]);
    expect(filterAndSortAllArticles(rows, { sort: "sessions", ascending: true }).map((row) => row.id)).toEqual(["three", "two", "one"]);
    expect(filterAndSortAllArticles(rows, { category: "b" }).map((row) => row.id)).toEqual(["one"]);
  });

});
