import { describe, expect, it, vi } from "vitest";
import { createAdviceRules } from "@/modules/traffic-reports/application/advice-rules";
import { adviseArticles, DEFAULT_ADVICE_RULES, type AdviceRules } from "@/modules/traffic-reports/domain/advice";
import { buildReportPeriod, type SessionRow } from "@/modules/traffic-reports/domain/report";

const period = buildReportPeriod(28, new Date("2026-12-30T04:00:00Z"));
type Visit = [channel: string, sessions: number, engaged: number];
const rowsFor = (slug: string, ...visits: Visit[]): SessionRow[] => visits.map(([channel, sessions, engagedSessions]) => ({
  date: period.endDate, landingPage: `/blog/${slug}`, channel, sourceMedium: "x / y", device: "mobile",
  sessions, engagedSessions, engagementSeconds: 0, keyEvents: 0,
}));
const article = (id: string) => ({ id, slug: id, formerSlugs: [] });

/** 目標文章 a 與撐起全站平均的 b；b 的互動率預設 60%。 */
function advise(target: SessionRow[], options: { rest?: SessionRow[]; search?: [string, { clicks: number; impressions: number }][]; rules?: Partial<AdviceRules> } = {}) {
  const rows = [...target, ...(options.rest ?? rowsFor("b", ["Direct", 100_000, 60_000]))];
  return adviseArticles({
    rows, period, articles: [article("a"), article("b")], search: new Map(options.search), rules: { ...DEFAULT_ADVICE_RULES, ...options.rules },
  }).get("a");
}
const suggestion = (...args: Parameters<typeof advise>) => {
  const advice = advise(...args);
  return advice?.status === "suggested" ? advice.suggestion : advice?.status;
};
const LOW_CLICKS: [string, { clicks: number; impressions: number }][] = [["a", { clicks: 10, impressions: 1000 }], ["b", { clicks: 90, impressions: 500 }]];

describe("建議檢查的文章", () => {
  it("進站未滿 30 次不判斷，滿 30 次才判斷；前期不計入", () => {
    const previous = rowsFor("a", ["Direct", 500, 300]).map((row) => ({ ...row, date: period.previousEndDate }));
    expect(advise([...rowsFor("a", ["Direct", 29, 0]), ...previous])).toEqual({ status: "insufficient" });
    expect(suggestion(rowsFor("a", ["Direct", 30, 0]))).toBe("檢查開頭是否回答讀者的問題");
    expect(advise([])).toEqual({ status: "insufficient" });
  });

  it("曝光高於平均且點擊率低於全站八成時，建議檢查標題並說明數字", () => {
    expect(advise(rowsFor("a", ["Direct", 50, 30]), { search: LOW_CLICKS })).toEqual({
      status: "suggested", suggestion: "檢查標題與搜尋描述", reason: "搜尋曝光高，但點擊率 1.0%，低於全站 6.7%",
    });
  });

  it.each([
    ["曝光不高於平均", [["a", { clicks: 1, impressions: 500 }], ["b", { clicks: 90, impressions: 500 }]]],
    ["點擊率剛好是全站的八成", [["a", { clicks: 80, impressions: 1000 }], ["b", { clicks: 40, impressions: 200 }]]],
    ["全站沒有任何點擊", [["a", { clicks: 0, impressions: 1000 }]]],
    ["沒有搜尋資料", []],
  ] as [string, typeof LOW_CLICKS][])("%s時不建議檢查標題", (_name, search) => {
    expect(suggestion(rowsFor("a", ["Direct", 50, 30]), { search })).toBe("fine");
  });

  it.each([
    ["互動率剛好低 10 個百分點", [["Direct", 100, 50]], "檢查開頭是否回答讀者的問題"],
    ["互動率低不到 10 個百分點", [["Direct", 100, 51]], "fine"],
    ["AI 助理剛好占 30%", [["AI Assistant", 30, 18], ["Direct", 70, 42]], "保留清楚的定義與重點，定期更新"],
    ["AI 助理不到 30%", [["AI Assistant", 29, 18], ["Direct", 71, 42]], "fine"],
    ["社群超過 60% 且搜尋低於 15%", [["Organic Social", 61, 37], ["Organic Search", 14, 8], ["Direct", 25, 15]], "補上搜尋字詞、常見問題與小標"],
    ["社群剛好 60%", [["Organic Social", 60, 36], ["Direct", 40, 24]], "fine"],
    ["搜尋剛好 15%", [["Organic Social", 65, 39], ["Organic Search", 15, 9], ["Direct", 20, 12]], "fine"],
  ] as [string, Visit[], string][])("%s", (_name, visits, expected) => {
    // 目標文章的進站不可影響全站互動率，邊界才準確
    const siteAt60 = rowsFor("b", ["Direct", 100_000, 60_000 + visits.reduce((sum, [, sessions, engaged]) => sum + sessions * 0.6 - engaged, 0)]);
    expect(suggestion(rowsFor("a", ...visits), { rest: siteAt60 })).toBe(expected);
  });

  it("互動率高但進站低於平均時建議再發社群；進站不低於平均則不建議", () => {
    expect(suggestion(rowsFor("a", ["Direct", 100, 66]))).toBe("再發一次社群，補內部連結");
    expect(suggestion(rowsFor("a", ["Direct", 100, 66]), { rest: rowsFor("b", ["Direct", 100, 40]) })).toBe("fine");
  });

  it("同時符合多項時採用最前面的一項", () => {
    const visits = rowsFor("a", ["AI Assistant", 100, 10]);
    expect(suggestion(visits, { search: LOW_CLICKS })).toBe("檢查標題與搜尋描述");
    expect(suggestion(visits)).toBe("檢查開頭是否回答讀者的問題");
  });

  it("調整門檻後依新門檻判斷", () => {
    expect(suggestion(rowsFor("a", ["Direct", 30, 0]), { rules: { minSessions: 31 } })).toBe("insufficient");
    expect(suggestion(rowsFor("a", ["Direct", 100, 45]), { rules: { engagementBelow: 20 } })).toBe("fine");
  });
});

describe("判斷門檻的設定", () => {
  const setup = (stored: unknown) => {
    const rules = { read: vi.fn(async () => stored), write: vi.fn(async () => undefined) };
    return { rules, useCases: createAdviceRules({ rules }) };
  };

  it.each([null, {}, { ...DEFAULT_ADVICE_RULES, aiShare: "30" }])("儲存內容為 %j 時使用預設門檻", async (stored) => {
    expect(await setup(stored).useCases.get()).toEqual(DEFAULT_ADVICE_RULES);
  });

  it("儲存後讀回相同門檻", async () => {
    const changed = { ...DEFAULT_ADVICE_RULES, minSessions: 50 };
    const { rules, useCases } = setup(changed);
    expect(await useCases.update(changed)).toEqual(changed);
    expect(rules.write).toHaveBeenCalledWith(changed);
    expect(await useCases.get()).toEqual(changed);
  });

  it.each([{ aiShare: 0 }, { aiShare: 101 }, { aiShare: 1.5 }, { minSessions: 0 }, { minSessions: null }, { extra: 1 }])("拒絕 %j 且不寫入", async (change) => {
    const { rules, useCases } = setup(null);
    await expect(useCases.update({ ...DEFAULT_ADVICE_RULES, ...change })).rejects.toThrow();
    expect(rules.write).not.toHaveBeenCalled();
  });
});
