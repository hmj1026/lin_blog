"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { NewsletterBackfillBatchClient } from "./newsletter-backfill-batch-client";
import { AdminFeedback } from "./admin-feedback";
import type { NewsletterBackfillPreviewResult } from "@/modules/newsletter";

const categoryLabels: Record<string, string> = { ELIGIBLE: "合格申請", PROCESSED: "已處理或已有工作", INACTIVE: "已確認／已取消", EXPIRED: "已到期", INSUFFICIENT_TIME: "剩餘期限不足", LEGACY: "舊來源或不符延後聲明" };

/** 補寄只讀預覽，資料及截止由伺服器決定，不提供自訂收件名單。 */
export function NewsletterBackfillPreviewClient({ canSend }: { canSend: boolean }) {
  const [preview, setPreview] = useState<NewsletterBackfillPreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** 即使寄信未就緒仍可預覽；此操作不授權實際寄送。 */
  async function createPreview() {
    if (!canSend || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/subscribers/backfill/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const result = await parseApiResponse<NewsletterBackfillPreviewResult>(response);
      if (!isApiSuccess(response, result)) throw new Error("PREVIEW_UNAVAILABLE");
      setPreview(result.data);
    } catch { setError("預覽未完成，請重新嘗試。"); }
    finally { setBusy(false); }
  }

  return <section aria-label="延後確認補寄預覽" className="space-y-4 rounded-2xl border border-line bg-white p-5 dark:bg-base-100">
    <h2 className="text-lg font-semibold text-primary">延後確認補寄預覽</h2>
    <p className="text-sm leading-6">只預覽接受新版延後確認說明的待確認申請，不會寄信或建立可執行批次。開始時會重新核對，之後的確認、取消或到期可能使筆數減少。</p>
    {canSend ? <Button type="button" disabled={busy} onClick={createPreview}>{busy ? "產生預覽中…" : "產生補寄預覽"}</Button> : <p>預覽需要訂閱服務寄送權限。</p>}
    {preview ? <>
      <p className="text-sm">截止時間：{new Date(preview.cutoff).toISOString()}；預覽有效至：{new Date(preview.expiresAt).toISOString()}</p>
      <p className="text-sm">範圍：延後確認來源與新版聲明、待確認且剩餘至少 {preview.filters.minimumRemainingHours} 小時。規則版本：{preview.version}</p>
      <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">{Object.entries(preview.counts).map(([key, count]) => <div key={key}><dt>{categoryLabels[key]}</dt><dd className="mt-1 text-xl font-semibold">{count}</dd></div>)}</dl>
      <p>至少 {preview.minimumQuotaDays} 個有額度日；補寄每日最多 {preview.budget.backfillDailyLimit} 封。</p>
      <p className="text-sm">今日全站剩餘 {preview.budget.dailyRemaining} 封，本月剩餘 {preview.budget.monthlyRemaining} 封。UTC 日重置：{new Date(preview.budget.nextDay).toISOString()}；月重置：{new Date(preview.budget.nextMonth).toISOString()}。</p>
      <p className="text-sm">這是最低工作量估算，不保證完成日期；月額度、其他服務信與資料期限都會影響實際進度。</p>
      <p>寄信準備：{preview.readiness.ready ? "符合近期測試條件" : "尚未就緒"}。{!preview.readiness.emailEnabled ? "寄信尚未開啟。" : null}{preview.readiness.missingKeys.length ? `缺少或無效：${preview.readiness.missingKeys.join("、")}。` : null}{!preview.readiness.ready ? "開始補寄前需要目前配置最近 24 小時的成功測試。" : null}</p>
    </> : null}
    <NewsletterBackfillBatchClient canSend={canSend} preview={preview} />
    {error ? <AdminFeedback tone="error" message={error} /> : null}
  </section>;
}
