import { formatTaipeiDateTime } from "@/lib/format";
import { trafficReportQueries } from "@/lib/server-queries";
import type { ReportFailureCode, TrafficReport } from "@/modules/traffic-reports";

const FAILURE_MESSAGES: Record<ReportFailureCode, string> = {
  INVALID_CONFIG: "設定格式有誤，請檢查服務帳戶金鑰與資源編號或網址。",
  AUTHENTICATION: "服務帳戶金鑰無法登入，可能已停用或刪除。",
  PERMISSION: "服務帳戶沒有這個資源的檢視權限，或資源編號、網址不正確。",
  API_DISABLED: "Google Cloud 專案尚未啟用這個 API。",
  RATE_LIMITED: "已達 Google 的查詢上限，請稍後再試。",
  INVALID_REQUEST: "Google 不接受這次查詢，請通知網站工程師。",
  INVALID_RESPONSE: "Google 回傳的資料不完整，請稍後再試。",
  UNAVAILABLE: "暫時無法連線到 Google，請稍後再試。",
};

type ConnectionItemProps<Row> = {
  name: string;
  report: TrafficReport<Row>;
  /** Google 可能還沒處理完的天數，避免被當成完整數字。 */
  delay: string;
  summary: (rows: Row[]) => string;
};

function ConnectionItem<Row>({ name, report, delay, summary }: ConnectionItemProps<Row>) {
  return (
    <div className="space-y-1">
      <dt className="text-sm font-semibold text-primary">{name}</dt>
      {report.status === "unconfigured" ? (
        <dd className="text-sm text-base-300">尚未設定。需由主機管理者設定：<span className="break-all">{report.missing.join("、")}</span></dd>
      ) : null}
      {report.status === "failed" ? <dd role="alert" className="text-sm text-danger">無法讀取：{FAILURE_MESSAGES[report.code]}</dd> : null}
      {report.status === "ok" ? (
        <dd className="text-sm text-base-300">
          已連線。{report.period.startDate} 至 {report.period.endDate}：{summary(report.rows)}
          <span className="block text-xs">讀取時間 {formatTaipeiDateTime(report.fetchedAt)}，約每小時更新；{delay}的資料可能尚未完整</span>
        </dd>
      ) : null}
    </div>
  );
}

/** GA4 與 Search Console 的連線狀態；兩者各自顯示，任一方失敗不影響頁面其他內容。 */
export async function TrafficConnectionStatus() {
  const [sessions, pages] = await Promise.all([
    trafficReportQueries.getSessions({ days: 28 }),
    trafficReportQueries.getSearchPages({ days: 28 }),
  ]);
  const startDate = sessions.status === "ok" ? sessions.period.startDate : "";

  return (
    <section aria-labelledby="traffic-connection-heading" className="space-y-3 admin-card p-5">
      <h2 id="traffic-connection-heading" className="text-lg font-semibold text-primary">Google 資料連線</h2>
      <dl className="grid gap-4 md:grid-cols-2">
        <ConnectionItem
          name="Google Analytics（GA4）"
          report={sessions}
          delay="最近一兩天"
          summary={(rows) => `進站 ${rows.reduce((total, row) => (row.date >= startDate ? total + row.sessions : total), 0)} 次`}
        />
        <ConnectionItem name="Google Search Console" report={pages} delay="最近兩三天" summary={(rows) => `${rows.length} 個網頁有搜尋曝光`} />
      </dl>
    </section>
  );
}
