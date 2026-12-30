import { z } from "zod";
import type { SearchSource } from "../../application/ports";
import { TrafficReportError, type DateRange } from "../../domain/report";
import type { GoogleClient } from "./client";

const PAGE_LIMIT = 25_000;
/** 依點擊次數由高至低，只取前 100 個字詞。 */
const QUERY_LIMIT = 100;

const responseSchema = z.object({
  rows: z.array(z.object({
    keys: z.tuple([z.string()]),
    clicks: z.number(),
    impressions: z.number(),
    position: z.number(),
  })).default([]),
});

/** Search Console 網頁搜尋成效；日期以太平洋時間計算，只含已定案的資料。 */
export function createSearchConsoleSource(client: GoogleClient, siteUrl: string): SearchSource {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;

  async function query(range: DateRange, options: Record<string, unknown>) {
    const parsed = responseSchema.safeParse(await client.post(url, { ...range, ...options }));
    if (!parsed.success) throw new TrafficReportError("INVALID_RESPONSE");
    return parsed.data.rows.map(({ keys: [key], clicks, impressions, position }) => ({ key, clicks, impressions, position }));
  }

  return {
    async readPages({ startDate, endDate }) {
      const rows = await query({ startDate, endDate }, { dimensions: ["page"], rowLimit: PAGE_LIMIT });
      return rows.map(({ key, ...metrics }) => ({ page: key, ...metrics }));
    },
    async readQueries({ startDate, endDate, page }) {
      const rows = await query({ startDate, endDate }, {
        dimensions: ["query"],
        dimensionFilterGroups: [{ filters: [{ dimension: "page", operator: "equals", expression: page }] }],
        rowLimit: QUERY_LIMIT,
      });
      return rows.map(({ key, ...metrics }) => ({ query: key, ...metrics }));
    },
  };
}
