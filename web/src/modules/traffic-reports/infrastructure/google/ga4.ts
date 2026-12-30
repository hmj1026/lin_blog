import { z } from "zod";
import type { SessionSource } from "../../application/ports";
import { TrafficReportError } from "../../domain/report";
import type { GoogleClient } from "./client";

const DIMENSIONS = ["date", "landingPage", "sessionDefaultChannelGroup", "sessionSourceMedium", "deviceCategory"];
const METRICS = ["sessions", "engagedSessions", "userEngagementDuration", "keyEvents"];
/** API 單次上限；未指定時只回傳一萬筆。 */
const ROW_LIMIT = 250_000;

const dimension = z.object({ value: z.string().default("") }).transform(({ value }) => value);
const metric = z.object({ value: z.string().min(1).transform(Number).pipe(z.number()) }).transform(({ value }) => value);
const responseSchema = z.object({
  rowCount: z.number().default(0),
  rows: z.array(z.object({
    dimensionValues: z.tuple([dimension, dimension, dimension, dimension, dimension]),
    metricValues: z.tuple([metric, metric, metric, metric]),
  })).default([]),
});

/** GA4 Data API（v1beta）的工作階段明細。 */
export function createGa4SessionSource(client: GoogleClient, propertyId: string): SessionSource {
  return {
    async readSessions({ startDate, endDate }) {
      const body = await client.post(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
        dateRanges: [{ startDate, endDate }],
        dimensions: DIMENSIONS.map((name) => ({ name })),
        metrics: METRICS.map((name) => ({ name })),
        limit: String(ROW_LIMIT),
      });
      const parsed = responseSchema.safeParse(body);
      // 不完整的明細會讓加總偏低，寧可顯示錯誤
      if (!parsed.success || parsed.data.rows.length < parsed.data.rowCount) throw new TrafficReportError("INVALID_RESPONSE");

      return parsed.data.rows.map(({ dimensionValues, metricValues }) => {
        const [date, landingPage, channel, sourceMedium, device] = dimensionValues;
        const [sessions, engagedSessions, engagementSeconds, keyEvents] = metricValues;
        return {
          date: date.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"),
          landingPage, channel, sourceMedium, device, sessions, engagedSessions, engagementSeconds, keyEvents,
        };
      });
    },
  };
}
