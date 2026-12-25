"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";
import { IRREVERSIBLE_NOTICES, IrreversibleNotice } from "./irreversible-notice";
import { newsletterDeliveryLabels } from "./newsletter-delivery-labels";
import type { NewsletterAdministrationStatus } from "@/modules/newsletter";

/** 固定收件人測試與 readiness；顯示接受證據，不推論實際收件。 */
export function NewsletterTestClient({ initialStatus, canSend }: { initialStatus: NewsletterAdministrationStatus | null; canSend: boolean }) {
  const [status, setStatus] = useState(initialStatus);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "error" | "success"; message: string } | null>(null);

  /** 使用者可重新讀取背景工作結果；任何失敗都保留可重試入口。 */
  async function refresh() {
    const response = await fetch("/api/admin/subscribers/test", { cache: "no-store" });
    const result = await parseApiResponse<NewsletterAdministrationStatus>(response);
    if (!isApiSuccess(response, result)) throw new Error("STATUS_UNAVAILABLE");
    setStatus(result.data);
  }

  /** POST 不攜帶信箱／內容；成功只表示工作已建立。 */
  async function operate(send: boolean) {
    if (busy || send && !canSend) return;
    setConfirming(false);
    setBusy(true);
    setFeedback(null);
    try {
      if (send) {
        const response = await fetch("/api/admin/subscribers/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        const result = await parseApiResponse<unknown>(response);
        if (!isApiSuccess(response, result)) throw new Error("TEST_UNAVAILABLE");
        setFeedback({ tone: "success", message: "測試工作已建立；請等待背景執行後重新整理狀態，並人工核對收件。" });
      }
      await refresh();
    } catch {
      setFeedback({ tone: "error", message: "測試或狀態更新未完成，請核對設定後重新整理。" });
    } finally { setBusy(false); }
  }

  return <section aria-label="管理者寄信測試" className="space-y-4 admin-card p-5">
    <h2 className="text-lg font-semibold text-primary">管理者寄信測試</h2>
    {status ? <>
      <p>寄信設定：{status.missingKeys.length ? `缺少或無效：${status.missingKeys.join("、")}` : "設定齊備"}；{status.emailEnabled ? "寄信已開啟" : "寄信已關閉"}</p>
      <p>最近測試：{status.latestTest ? newsletterDeliveryLabels[status.latestTest.status] ?? "請重新整理" : "尚無紀錄"}</p>
      {status.lastAcceptedAt ? <p>目前配置最近接受時間：{new Date(status.lastAcceptedAt).toISOString()}</p> : null}
      <p>補寄準備：{status.ready ? "符合目前配置的 24 小時測試條件" : "尚未就緒，需目前配置的近期成功測試"}</p>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt>本地每日用量</dt><dd>{status.quota.dailyUsed} / {status.quota.dailyLimit}；UTC 重置：{new Date(status.quota.nextDay).toISOString()}</dd></div>
        <div><dt>本地每月用量</dt><dd>{status.quota.monthlyUsed} / {status.quota.monthlyLimit}；UTC 重置：{new Date(status.quota.nextMonth).toISOString()}</dd></div>
      </dl>
    </> : <p role="alert">測試狀態暫時無法讀取，請重新整理。</p>}
    <p className="text-sm leading-6 text-base-300">只寄到預先設定的管理者測試信箱，不會建立訂閱。服務商接受不代表實際到信，請人工核對收件、垃圾郵件及 Reply-To。更換配置後需重新測試；24 小時條件只用於開始或恢復補寄。</p>
    <div className="flex flex-wrap gap-3">
      {canSend ? <Button type="button" disabled={busy || !status?.emailEnabled || !!status.missingKeys.length} onClick={() => setConfirming(true)}>提出管理者測試信</Button> : <p className="text-sm">測試寄信需要訂閱服務寄送權限。</p>}
      <Button variant="secondary" type="button" disabled={busy} onClick={() => operate(false)}>重新整理測試狀態</Button>
    </div>
    {feedback ? <AdminFeedback {...feedback} /> : null}
    <ConfirmationDialog open={confirming} title="確認寄出測試信" confirmLabel="確認寄出"
      description={<>將寄到預先設定的管理者測試信箱。<IrreversibleNotice>{IRREVERSIBLE_NOTICES.sendEmail}</IrreversibleNotice></>}
      onConfirm={() => operate(true)} onCancel={() => setConfirming(false)} />
  </section>;
}
