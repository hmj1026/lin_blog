import { utcDateKey } from "@/lib/format";
import type { ReportDays, ReportPeriod, SearchPageRow, SessionRow } from "./report";

/** 對應進站頁用的文章資料；代稱在整站不重複，因此不需分辨文章或案例。 */
export type TrackedArticle = { id: string; slug: string; formerSlugs: string[] };

/** 沒有進站時比率與時間為 null，不可顯示成 0。 */
export type SessionSummary = {
  sessions: number;
  engagementRate: number | null;
  averageSeconds: number | null;
  keyEvents: number;
};

export type SourceSummary = SessionSummary & {
  channel: string;
  name: string;
  /** 合併在這個名稱下的 GA4「來源 / 媒介」。 */
  details: string[];
  previous: number;
};

export type ChannelSummary = { channel: string; sessions: number; previous: number; sources: SourceSummary[] };
export type ArticleSummary = SessionSummary & { id: string; mainSource: string | null };
export type TrendPoint = { startDate: string; sessions: number };

export type TrafficAnalysis = {
  /** 一律為全部管道，供切換管道時比較。 */
  channels: ChannelSummary[];
  /** 以下只計算選取的管道；趨勢、裝置、文章加其他頁面的進站次數都等於 total。 */
  total: SessionSummary;
  previous: SessionSummary;
  trend: TrendPoint[];
  devices: Array<{ device: string; sessions: number }>;
  articles: ArticleSummary[];
  /** 首頁、列表，以及已下架的文章。 */
  otherPages: SessionSummary;
};

type SourceName = (sourceMedium: string) => string;

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
const WEEK = 7;
/** 超過這個天數改以每週一段，長條才不會太密。 */
const DAILY_TREND_LIMIT = 28;
const ARTICLE_PATH = /^\/(?:blog|cases)\/([^/]+)\/?$/;

const sum = (rows: SessionRow[], key: "sessions" | "engagedSessions" | "engagementSeconds" | "keyEvents") =>
  rows.reduce((total, row) => total + row[key], 0);

export function summarize(rows: SessionRow[]): SessionSummary {
  const sessions = sum(rows, "sessions");
  return {
    sessions,
    engagementRate: sessions ? sum(rows, "engagedSessions") / sessions : null,
    averageSeconds: sessions ? sum(rows, "engagementSeconds") / sessions : null,
    keyEvents: sum(rows, "keyEvents"),
  };
}

export const isCurrent = (row: SessionRow, period: ReportPeriod) => row.date >= period.startDate;
const bySessions = (a: { sessions: number }, b: { sessions: number }) => b.sessions - a.sessions;

/** 解碼網址；編碼不完整的網址維持原樣，不會對應到任何文章。 */
function decode(value: string): string {
  try {
    return decodeURIComponent(value).normalize("NFC");
  } catch (error) {
    if (!(error instanceof URIError)) throw error;
    return value;
  }
}

/** 改過代稱的文章，舊網址的進站也算在同一篇；現用代稱優先於其他文章的舊代稱。 */
export function createArticleLookup(articles: TrackedArticle[]): (row: SessionRow) => string | undefined {
  const ids = new Map([
    ...articles.flatMap(({ id, formerSlugs }) => formerSlugs.map((slug) => [slug.normalize("NFC"), id] as const)),
    ...articles.map(({ id, slug }) => [slug.normalize("NFC"), id] as const),
  ]);
  return ({ landingPage }) => {
    const slug = ARTICLE_PATH.exec(landingPage)?.[1];
    return slug && ids.get(decode(slug));
  };
}

/** 依管道與來源名稱加總，由多到少；只有前期才有的來源也保留。 */
function summarizeSources(rows: SessionRow[], period: ReportPeriod, sourceName: SourceName): SourceSummary[] {
  const groups = Map.groupBy(rows, (row) => JSON.stringify([row.channel, sourceName(row.sourceMedium)]));
  return [...groups.values()]
    .map((group) => {
      const summary = summarize(group.filter((row) => isCurrent(row, period)));
      return {
        ...summary,
        channel: group[0].channel,
        name: sourceName(group[0].sourceMedium),
        details: [...new Set(group.map((row) => row.sourceMedium))],
        previous: sum(group, "sessions") - summary.sessions,
      };
    })
    .sort(bySessions);
}

function summarizeChannels(rows: SessionRow[], period: ReportPeriod, sourceName: SourceName): ChannelSummary[] {
  return [...Map.groupBy(summarizeSources(rows, period, sourceName), (source) => source.channel)]
    .map(([channel, sources]) => ({
      channel,
      sources,
      sessions: sources.reduce((total, source) => total + source.sessions, 0),
      previous: sources.reduce((total, source) => total + source.previous, 0),
    }))
    .sort(bySessions);
}

/** 沒有進站的日期補 0，避免圖上少了日期。 */
function buildTrend(rows: SessionRow[], period: ReportPeriod, days: ReportDays): TrendPoint[] {
  const step = days > DAILY_TREND_LIMIT ? WEEK : 1;
  const first = Date.parse(period.startDate);
  const totals = Map.groupBy(rows, (row) => Math.floor((Date.parse(row.date) - first) / DAY_IN_MILLISECONDS / step));
  return Array.from({ length: Math.ceil(days / step) }, (_, index) => ({
    startDate: utcDateKey(new Date(first + index * step * DAY_IN_MILLISECONDS)),
    sessions: sum(totals.get(index) ?? [], "sessions"),
  }));
}

/** 流量分析頁的所有數字；全部來自同一份明細，加總才會一致。 */
export function analyzeTraffic(input: {
  rows: SessionRow[];
  period: ReportPeriod;
  days: ReportDays;
  /** GA4 管道名稱；未提供時為全部管道。 */
  channel?: string;
  articles: TrackedArticle[];
  sourceName: SourceName;
}): TrafficAnalysis {
  const { period, sourceName } = input;
  const selected = input.channel ? input.rows.filter((row) => row.channel === input.channel) : input.rows;
  const current = selected.filter((row) => isCurrent(row, period));
  const byArticle = Map.groupBy(current, createArticleLookup(input.articles));
  const total = summarize(current);

  return {
    channels: summarizeChannels(input.rows, period, sourceName),
    total,
    previous: summarize(selected.filter((row) => !isCurrent(row, period))),
    trend: buildTrend(current, period, input.days),
    devices: [...Map.groupBy(current, (row) => row.device)]
      .map(([device, rows]) => ({ device, sessions: sum(rows, "sessions") }))
      .sort(bySessions),
    articles: input.articles.map(({ id }) => {
      const rows = byArticle.get(id) ?? [];
      return { id, ...summarize(rows), mainSource: summarizeSources(rows, period, sourceName)[0]?.name ?? null };
    }),
    otherPages: summarize(byArticle.get(undefined) ?? []),
  };
}

/** 單篇文章的本期成效與讀者來源，不受管道篩選影響。 */
export function analyzeArticle(input: {
  rows: SessionRow[];
  period: ReportPeriod;
  article: TrackedArticle;
  articles: TrackedArticle[];
  sourceName: SourceName;
}): { total: SessionSummary; sources: SourceSummary[] } {
  const articleOf = createArticleLookup(input.articles);
  const rows = input.rows.filter((row) => isCurrent(row, input.period) && articleOf(row) === input.article.id);
  return { total: summarize(rows), sources: summarizeSources(rows, input.period, input.sourceName) };
}

const normalizeUrl = (value: string) => decode(value).replace(/\/$/, "");

/** 依網址找出搜尋成效；Google 回傳的網址編碼大小寫可能不同，因此解碼後比對。 */
export function createSearchLookup(rows: SearchPageRow[]): (url: string) => SearchPageRow | undefined {
  // 同一網址有多列時取第一列（點擊最高）
  const pages = new Map(rows.toReversed().map((row) => [normalizeUrl(row.page), row]));
  return (url) => pages.get(normalizeUrl(url));
}
