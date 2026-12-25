"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { AdminFeedback } from "./admin-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";
import { IRREVERSIBLE_NOTICES, IrreversibleNotice } from "./irreversible-notice";
import { newsletterDeliveryLabels } from "./newsletter-delivery-labels";
import type { BackfillBatchResult, BackfillBatchAction, NewsletterBackfillPreviewResult } from "@/modules/newsletter";

const statusLabels: Record<string, string> = { ACTIVE: "執行中", PAUSED: "已暫停", CANCELLED: "已取消" };

/** 只讀最新 aggregate，實際工作與安全重試仍由既有服務處理。 */
async function readBatches(): Promise<{ data: BackfillBatchResult[]; readAt: number }> {
  const response = await fetch("/api/admin/subscribers/backfill/batches", { cache: "no-store" });
  const result = await parseApiResponse<BackfillBatchResult[]>(response);
  if (!isApiSuccess(response, result)) throw new Error("BATCH_UNAVAILABLE");
  return { data: result.data, readAt: Date.now() };
}

/** 手動批次控制，開始以預覽快照為界，取消明示在途信件無法撤回。 */
export function NewsletterBackfillBatchClient({ canSend, preview }: { canSend: boolean; preview: NewsletterBackfillPreviewResult | null }) {
  const [batches, setBatches] = useState<BackfillBatchResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [pendingSend, setPendingSend] = useState<{ action: "start" | "resume"; id?: string } | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [readAt, setReadAt] = useState(0);
  const [feedback, setFeedback] = useState<{ tone: "error" | "success"; message: string } | null>(null);
  useEffect(() => {
    let active = true;
    readBatches().then(({ data, readAt }) => { if (active) { setBatches(data); setReadAt(readAt); } }).catch(() => { if (active) setFeedback({ tone: "error", message: "批次暫時無法讀取，請重新整理。" }); });
    return () => { active = false; };
  }, []);

  const cancelTrigger = useRef<HTMLButtonElement | null>(null);
  /** 放棄取消批次，焦點回到原按鈕。 */
  function closeCancel() {
    setCancelId(null);
    cancelTrigger.current?.focus();
  }
  useEffect(() => {
    if (!cancelId || busy || pendingSend) return;
    // 開啟確認區後焦點仍在原按鈕，所以在 document 監聽
    const onKeyDown = (event: KeyboardEvent) => {
      // 輸入法取消選字與其他對話框的 Esc 不算
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      closeCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [cancelId, busy, pendingSend]);

  /** API 重新核對權限、readiness 與資格；UI 不提供任意 Email 或操作者。 */
  async function operate(action?: BackfillBatchAction | "start", id?: string) {
    if (busy || action && !canSend || action === "cancel" && !checked) return;
    setPendingSend(null);
    setBusy(true);
    setFeedback(null);
    try {
      if (action) {
        if (action === "start" && !preview) return;
        const body = action === "start" ? { action, previewId: preview!.id } : { action, id };
        const response = await fetch("/api/admin/subscribers/backfill/batches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const result = await parseApiResponse<BackfillBatchResult>(response);
        if (!isApiSuccess(response, result)) throw new Error("BATCH_CHANGED");
        setCancelId(null);
        setChecked(false);
        setFeedback({ tone: "success", message: action === "start" ? `已建立批次，實際納入 ${result.data.included} 筆，略過 ${result.data.skipped} 筆。` : "批次控制已更新；在途信件無法撤回。" });
      }
      const latest = await readBatches();
      setBatches(latest.data);
      setReadAt(latest.readAt);
    } catch { setFeedback({ tone: "error", message: "批次狀態或準備條件已改變。請重新整理；開始／恢復須開啟寄信並完成目前配置的 24 小時內測試，過期預覽須重新產生。" }); }
    finally { setBusy(false); }
  }

  return <section aria-label="補寄批次進度" className="space-y-4 border-t border-line pt-4">
    <h3 className="text-lg font-semibold">補寄批次進度</h3>
    <p className="text-sm">Provider 已接受不代表送達或完成訂閱；讀者仍須明確確認。暫停或取消只停止未開始工作，保存期限不會延長。</p>
    {canSend && preview ? <Button type="button" disabled={busy || !preview.readiness.ready || preview.counts.ELIGIBLE === 0} onClick={() => setPendingSend({ action: "start" })}>開始補寄</Button> : null}
    {batches.length === 0 ? <p>目前沒有補寄批次。</p> : <ul className="space-y-4">{batches.map(batch => {
      const pending = batch.counts.QUEUED + batch.counts.SENDING + batch.counts.RETRYABLE;
      const stale = batch.status === "ACTIVE" && pending > 0 && readAt - new Date(batch.progressAt).getTime() > 15 * 60_000;
      return <li key={batch.id} className="space-y-3 rounded-lg border border-line p-4">
        <p className="break-all font-medium">批次 {batch.id}：{batch.status === "ACTIVE" && pending === 0 && batch.counts.UNKNOWN === 0 ? "處理完成" : statusLabels[batch.status]}</p>
        <p>實際納入 {batch.included} 筆，開始時略過 {batch.skipped} 筆。</p>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">{Object.entries(batch.counts).map(([key, count]) => <div key={key}><dt>{newsletterDeliveryLabels[key] ?? key}</dt><dd>{count}</dd></div>)}</dl>
        <p className="text-sm">最近進度：{new Date(batch.progressAt).toISOString()}；最近控制：{new Date(batch.updatedAt).toISOString()}</p>
        {stale ? <p role="status">Cron 尚未前進超過 15 分鐘；請核對背景工作、UTC 配額與寄信設定。</p> : null}
        {batch.pauseCode === "CONFIGURATION_CHANGED" ? <p>配置已改變，請重新測試後手動恢復。</p> : null}
        {canSend && batch.status !== "CANCELLED" ? <div className="flex flex-wrap gap-3">
          <Button variant="secondary" type="button" disabled={busy} onClick={() => batch.status === "PAUSED" ? setPendingSend({ action: "resume", id: batch.id }) : operate("pause", batch.id)}>{batch.status === "PAUSED" ? "恢復批次" : "暫停批次"}</Button>
          <Button variant="danger" type="button" disabled={busy} onClick={(event) => { cancelTrigger.current = event.currentTarget; setCancelId(batch.id); setChecked(false); }}>取消批次</Button>
        </div> : null}
      </li>;
    })}</ul>}
    <p className="text-sm">可重試或結果不明工作，請使用「寄送重試與核對」逐筆處理。沿用原工作與原訊息，不提供換識別全部重寄。</p>
    {cancelId ? <fieldset disabled={busy} className="space-y-3 rounded-lg border border-line p-4">
      <legend>取消批次</legend>
      <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} />我了解在途信件無法撤回，且取消不修改訂閱狀態。</label>
      <Button variant="danger" type="button" disabled={!checked} onClick={() => operate("cancel", cancelId)}>確認停止未開始工作</Button>
      <Button variant="secondary" type="button" onClick={closeCancel}>返回</Button>
    </fieldset> : null}
    <Button variant="secondary" type="button" disabled={busy} onClick={() => operate()}>重新整理批次進度</Button>
    {feedback ? <AdminFeedback {...feedback} /> : null}
    <ConfirmationDialog open={pendingSend !== null} title={pendingSend?.action === "resume" ? "確認恢復補寄" : "確認開始補寄"} confirmLabel={pendingSend?.action === "resume" ? "確認恢復" : "確認開始"}
      description={<IrreversibleNotice>{pendingSend?.action === "resume" ? IRREVERSIBLE_NOTICES.resumeBackfill : IRREVERSIBLE_NOTICES.startBackfill(preview?.counts.ELIGIBLE ?? 0)}</IrreversibleNotice>}
      onConfirm={() => operate(pendingSend?.action, pendingSend?.id)} onCancel={() => setPendingSend(null)} />
  </section>;
}
