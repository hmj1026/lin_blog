import type { DeliveryStatus } from "@/modules/newsletter/application/delivery-ports";

/** 僅展示工作彙總，provider 接受不代表到信或訂閱已確認。 */
export function NewsletterWorkStatus({ status }: { status: DeliveryStatus | null }) {
  if (!status) return <p role="alert">寄信工作狀態暫時無法讀取，請重新整理。</p>;
  const labels: Record<string, string> = { QUEUED: "待寄送", SENDING: "處理中", ACCEPTED: "Provider 已接受", FAILED: "寄送失敗", UNKNOWN: "結果不明，需核對", CANCELLED: "已略過", EXPIRED: "已到期" };
  return <section aria-label="寄信工作狀態" className="space-y-3 rounded-2xl border border-line bg-white p-5 dark:bg-base-100">
    <h2 className="text-lg font-semibold text-primary">寄信工作狀態</h2>
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">{Object.entries(labels).map(([key, label]) => <div key={key}><dt>{label}</dt><dd className="mt-1 text-xl font-semibold">{status.counts[key] ?? 0}</dd></div>)}</dl>
    <p className="text-sm">Provider 已接受不代表讀者已收到或完成確認。結果不明的工作不會自動重寄。</p>
    <p className="text-sm">最近背景執行：{status.worker?.lastFinishedAt ? status.worker.lastFinishedAt.toISOString() : "尚無紀錄；請確認每 5 分鐘 maintenance 已設定"}</p>
    {status.worker?.lastErrorCode || status.worker?.pauseCode ? <p role="status" className="text-sm">目前有寄送限制或背景執行問題；請核對服務設定與維運紀錄。</p> : null}
  </section>;
}
