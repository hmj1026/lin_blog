import type { ReactNode } from "react";
import type { ReportFailureCode } from "@/modules/traffic-reports/client";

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

export type ReportProblemState = { status: "unconfigured"; missing: string[] } | { status: "failed"; code: ReportFailureCode };

/** 讀不到 Google 資料的原因；不以 0 或空白代替。 */
export function ReportProblem({ name, report, children }: { name: string; report: ReportProblemState; children?: ReactNode }) {
  if (report.status === "failed") {
    return <p role="alert" className="text-sm text-danger">無法讀取 {name}：{FAILURE_MESSAGES[report.code]}{children}</p>;
  }
  return (
    <p className="text-sm text-base-300">
      尚未設定 {name}。需由主機管理者設定：<span className="break-all">{report.missing.join("、")}</span>。{children}
    </p>
  );
}
