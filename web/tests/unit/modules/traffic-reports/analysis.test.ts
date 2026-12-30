import { describe, expect, it } from "vitest";
import { analyzeArticle, analyzeTraffic, createSearchLookup } from "@/modules/traffic-reports/domain/analysis";
import { buildReportPeriod, type ReportDays, type SessionRow } from "@/modules/traffic-reports/domain/report";

const NOW = new Date("2026-12-30T04:00:00Z");
const period = buildReportPeriod(28, NOW);
const row = (overrides: Partial<SessionRow> = {}): SessionRow => ({
  date: "2026-12-29", landingPage: "/blog/smp", channel: "Organic Search", sourceMedium: "google / organic", device: "mobile",
  sessions: 10, engagedSessions: 6, engagementSeconds: 600, keyEvents: 1, ...overrides,
});
const articles = [
  { id: "smp", slug: "smp", formerSlugs: ["old-smp"] },
  { id: "ads", slug: "google-ads-關鍵字怎麼分組", formerSlugs: [] },
];
const sourceName = (value: string) => value.split(" / ")[0].replace("l.facebook.com", "facebook");
const analyze = (rows: SessionRow[], options: { channel?: string; days?: ReportDays } = {}) => {
  const days = options.days ?? 28;
  return analyzeTraffic({ rows, days, period: buildReportPeriod(days, NOW), channel: options.channel, articles, sourceName });
};
const total = (items: Array<{ sessions: number }>) => items.reduce((sum, item) => sum + item.sessions, 0);

const MIXED = [
  row(),
  row({ landingPage: "/", channel: "Direct", sourceMedium: "(direct) / (none)", device: "desktop", sessions: 4, engagedSessions: 1 }),
  row({ landingPage: "/blog/%E4%B8%8B%E6%9E%B6", sessions: 3 }),
  row({ landingPage: "(not set)", sessions: 2 }),
  row({ landingPage: "", sessions: 1 }),
  row({ landingPage: "/blog/%E4", sessions: 1 }),
  row({ date: period.startDate, channel: "Organic Social", sourceMedium: "facebook / social", sessions: 7 }),
  row({ date: period.previousEndDate, sessions: 100 }),
];

describe("流量分析的計算", () => {
  it.each([undefined, "Organic Search", "Direct"])("管道為 %s 時，管道、趨勢、裝置與文章的加總一致", (channel) => {
    const result = analyze(MIXED, { channel });
    const channels = result.channels.filter((item) => !channel || item.channel === channel);

    expect(result.total.sessions).toBeGreaterThan(0);
    expect(total(channels)).toBe(result.total.sessions);
    expect(total(result.trend)).toBe(result.total.sessions);
    expect(total(result.devices)).toBe(result.total.sessions);
    expect(total(result.articles) + result.otherPages.sessions).toBe(result.total.sessions);
  });

  it.each([7, 28, 90] as const)("%i 天的趨勢涵蓋整個期間且沒有遺漏進站", (days) => {
    const range = buildReportPeriod(days, NOW);
    const result = analyze([row({ date: range.startDate }), row({ date: range.endDate })], { days });

    expect(result.trend).toHaveLength(days === 90 ? 13 : days);
    expect(result.trend[0]).toEqual({ startDate: range.startDate, sessions: 10 });
    expect(result.trend.at(-1)?.sessions).toBe(10);
  });

  it("前期只列為比較，不計入本期", () => {
    const result = analyze(MIXED);
    expect(result.previous).toMatchObject({ sessions: 100, engagementRate: 0.06, keyEvents: 1 });
    expect(result.channels.find((item) => item.channel === "Organic Search")).toMatchObject({ sessions: 17, previous: 100 });
  });

  it("編碼的中文網址、結尾斜線、案例網址與舊代稱都算到同一篇文章", () => {
    const result = analyze([
      row({ landingPage: `/blog/${encodeURIComponent("google-ads-關鍵字怎麼分組")}/` }),
      row({ landingPage: "/blog/google-ads-關鍵字怎麼分組" }),
      row({ landingPage: "/blog/old-smp" }),
      row({ landingPage: "/cases/smp" }),
    ]);
    expect(result.articles.map((item) => [item.id, item.sessions])).toEqual([["smp", 20], ["ads", 20]]);
  });

  it("現用代稱優先於其他文章的舊代稱", () => {
    const result = analyzeTraffic({
      rows: [row({ landingPage: "/blog/a" })], days: 28, period, sourceName,
      articles: [{ id: "current", slug: "a", formerSlugs: [] }, { id: "former", slug: "b", formerSlugs: ["a"] }],
    });
    expect(result.articles.find((item) => item.id === "current")?.sessions).toBe(10);
  });

  it("互動率與平均時間以進站次數加權，沒有進站時為 null", () => {
    const result = analyze([row(), row({ sessions: 30, engagedSessions: 6, engagementSeconds: 200 })]);
    expect(result.articles[0]).toMatchObject({ sessions: 40, engagementRate: 0.3, averageSeconds: 20, keyEvents: 2, mainSource: "google" });
    expect(result.articles[1]).toEqual({ id: "ads", sessions: 0, engagementRate: null, averageSeconds: null, keyEvents: 0, mainSource: null });
  });

  it("同一管道中名稱相同的來源合併，並保留 GA4 原始名稱", () => {
    const social = { channel: "Organic Social" };
    const [channel] = analyze([
      row({ ...social, sourceMedium: "facebook / social" }),
      row({ ...social, sourceMedium: "l.facebook.com / referral", sessions: 5 }),
    ]).channels;
    expect(channel.sources).toHaveLength(1);
    expect(channel.sources[0]).toMatchObject({ name: "facebook", sessions: 15, details: ["facebook / social", "l.facebook.com / referral"] });
  });

  it("單篇文章只計算本期，來源由多到少", () => {
    const result = analyzeArticle({ rows: MIXED, period, article: articles[0], articles, sourceName });
    expect(result.total.sessions).toBe(17);
    expect(result.sources.map((item) => [item.name, item.sessions])).toEqual([["google", 10], ["facebook", 7]]);
  });

  it("搜尋成效以解碼後的完整網址比對", () => {
    const metrics = { clicks: 1, impressions: 2, position: 3 };
    const rows = [{ page: "https://a.test/blog/%e9%97%9c", ...metrics }, { page: "https://b.test/blog/%E9%97%9C", ...metrics }];
    expect(createSearchLookup(rows)("https://b.test/blog/%E9%97%9C")?.page).toBe(rows[1].page);
    expect(createSearchLookup(rows)("https://a.test/blog/%E9%97%9C")?.page).toBe(rows[0].page);
    expect(createSearchLookup(rows)("https://a.test/blog/x")).toBeUndefined();
  });
});
