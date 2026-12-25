"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { AdminFeedback } from "./admin-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";
import { IRREVERSIBLE_NOTICES, IrreversibleNotice } from "./irreversible-notice";
import { newsletterDeliveryLabels } from "./newsletter-delivery-labels";
import type { NewsletterRecoveryItem } from "@/modules/newsletter";

const purposeLabels: Record<string, string> = { confirmation: "確認信", management: "管理信", test: "管理者測試" };

/** 逐筆安全重試及核對結案，不提供未區分資格的全部重寄。 */
export function NewsletterRecoveryClient({ initialItems, canSend }: { initialItems: NewsletterRecoveryItem[] | null; canSend: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [retryId, setRetryId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "error" | "success"; message: string } | null>(null);

  /** 重新取得目前資格，避免沿用先前頁面的工作狀態。 */
  async function refresh() {
    const response = await fetch("/api/admin/subscribers/delivery", { cache: "no-store" });
    const result = await parseApiResponse<NewsletterRecoveryItem[]>(response);
    if (!isApiSuccess(response, result)) throw new Error("STATUS_UNAVAILABLE");
    setItems(result.data);
  }

  /** 所有操作都由 API 再次驗證原 key、狀態、權限與核對聲明。 */
  async function operate(id?: string, action?: "retry" | "close") {
    if (busy || action && !canSend || action === "close" && !checked) return;
    setRetryId(null);
    setBusy(true);
    setFeedback(null);
    try {
      if (id && action) {
        const response = await fetch("/api/admin/subscribers/delivery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action, ...(action === "close" ? { providerChecked: true } : {}) }) });
        const result = await parseApiResponse<unknown>(response);
        if (!isApiSuccess(response, result)) throw new Error("OPERATION_UNAVAILABLE");
        setReviewId(null);
        setChecked(false);
        // 同頁「寄信工作狀態」的計數由伺服器端產生
        router.refresh();
        setFeedback({ tone: "success", message: action === "close" ? "已停止此工作的後續重試；不代表送達，未知預算仍保留。" : "已保留原工作安排安全重試；仍須等待退避及寄送限制解除。" });
      }
      await refresh();
    } catch {
      setFeedback({ tone: "error", message: "工作狀態或安全條件已改變，請重新整理後核對。" });
    } finally { setBusy(false); }
  }

  return <section aria-label="寄送重試與核對" className="space-y-4 admin-card p-5">
    <h2 className="text-lg font-semibold text-primary">寄送重試與核對</h2>
    <p className="text-sm leading-6">每件最多 4 次嘗試，依 5 分鐘、30 分鐘、2 小時退避，並遵守服務商要求的等待時間。重試使用原識別與原訊息，受首次嘗試後 23 小時及憑證／申請期限限制。</p>
    {items === null ? <p role="alert">工作暫時無法讀取。</p> : items.length === 0 ? <p>目前沒有需要處理的寄送工作。</p> : <ul className="space-y-3">{items.map((item) => <li key={item.id} className="space-y-2 rounded-lg border border-line p-4">
      <p className="font-medium">{purposeLabels[item.purpose] ?? "服務信"}：{newsletterDeliveryLabels[item.status] ?? "請核對狀態"}</p>
      <p className="break-all text-sm">工作識別：{item.id}；已嘗試 {item.attempts} 次</p>
      <p className="text-sm">首次嘗試：{item.firstAttemptAt ? new Date(item.firstAttemptAt).toISOString() : "尚未嘗試"}；最早重試：{item.nextAttemptAt ? new Date(item.nextAttemptAt).toISOString() : "已停止自動重試，需人工核對"}</p>
      {!item.canRetry ? <p className="text-sm">目前不符合安全重試條件；請先核對服務商紀錄，不要以新識別重送此工作。</p> : null}
      {canSend ? <div className="flex flex-wrap gap-3">
        <Button type="button" disabled={busy || !item.canRetry} onClick={() => setRetryId(item.id)}>排程安全重試</Button>
        <Button variant="secondary" type="button" disabled={busy} onClick={() => { setReviewId(item.id); setChecked(false); }}>核對後結案</Button>
      </div> : null}
    </li>)}</ul>}
    {items && items.length >= 50 ? <p className="text-sm">最多顯示 50 筆；處理後請重新整理查看後續工作。</p> : null}
    {reviewId ? <fieldset className="space-y-3 rounded-lg border border-line p-4" disabled={busy}>
      <legend className="px-2">工作核對：{reviewId}</legend>
      <p className="text-sm">請先查核服務商紀錄。停止重試不代表收件或訂閱確認；結果不明的預算不會恢復。</p>
      <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />我已核對服務商紀錄，並理解結案不代表送達。</label>
      <div className="flex gap-3"><Button variant="danger" type="button" disabled={!checked} onClick={() => operate(reviewId, "close")}>停止此工作重試</Button><Button variant="secondary" type="button" onClick={() => { setReviewId(null); setChecked(false); }}>返回</Button></div>
    </fieldset> : null}
    <Button variant="secondary" type="button" disabled={busy} onClick={() => operate()}>重新整理寄送工作</Button>
    {feedback ? <AdminFeedback {...feedback} /> : null}
    <ConfirmationDialog open={retryId !== null} title="確認重試寄送" confirmLabel="確認重試"
      description={<>將依原工作與原訊息再次寄送。<IrreversibleNotice>{IRREVERSIBLE_NOTICES.sendEmail}</IrreversibleNotice></>}
      onConfirm={() => operate(retryId ?? undefined, "retry")} onCancel={() => setRetryId(null)} />
  </section>;
}
