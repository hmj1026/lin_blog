"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { IRREVERSIBLE_NOTICES, IrreversibleNotice } from "@/components/admin/irreversible-notice";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { useHydrated } from "@/hooks/use-hydrated";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import { INQUIRY_LIMITS, INQUIRY_STATUS_LABELS, INQUIRY_STATUSES, type InquiryStatus, type NotifyStatus } from "@/modules/inquiries/client";

export type InquiryDetail = {
  id: string;
  name: string;
  email: string;
  typeName: string;
  message: string;
  /** 依類型的選填欄位；只含已填寫的。 */
  details: Array<{ label: string; value: string }>;
  note: string | null;
  status: InquiryStatus;
  receivedAt: string;
  purgeDate: string;
  deleted: boolean;
  notifyStatus: NotifyStatus | null;
  updatedAt: string;
};

const NOTIFY_LABELS: Record<NotifyStatus, string> = { DISABLED: "收件時通知未啟用", SENT: "通知已寄出", FAILED: "通知寄送失敗" };

/** 只編碼位址本身，避免信箱中的字元變成 mailto 的其他欄位。 */
const mailto = (email: string) => `mailto:${encodeURIComponent(email).replaceAll("%40", "@")}`;

export function InquiryDetailClient({ inquiry, notificationActive }: { inquiry: InquiryDetail; notificationActive: boolean }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [saved, setSaved] = useState({ status: inquiry.status, note: inquiry.note ?? "" });
  const [status, setStatus] = useState(saved.status);
  const [note, setNote] = useState(saved.note);
  const [notifyStatus, setNotifyStatus] = useState(inquiry.notifyStatus);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string; conflict?: boolean } | null>(null);
  const [updatedAt, setUpdatedAt] = useState(inquiry.updatedAt);
  const [confirming, setConfirming] = useState<"delete" | "resend" | null>(null);
  const unsaved = useUnsavedChanges(!inquiry.deleted && (status !== saved.status || note !== saved.note));

  // 刪除狀態改變（還原後重新讀取）時，欄位一律改用新讀到的資料
  const [wasDeleted, setWasDeleted] = useState(inquiry.deleted);
  if (wasDeleted !== inquiry.deleted) {
    const next = { status: inquiry.status, note: inquiry.note ?? "" };
    setWasDeleted(inquiry.deleted);
    setSaved(next);
    setStatus(next.status);
    setNote(next.note);
    setNotifyStatus(inquiry.notifyStatus);
    setUpdatedAt(inquiry.updatedAt);
  }

  /** 成功時回傳資料並重新讀取伺服器內容；失敗時保留輸入。 */
  async function call<T>(method: string, body: unknown, success: string, path = ""): Promise<T | undefined> {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/admin/inquiries/${inquiry.id}${path}`, {
        method,
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      const json = await parseApiResponse<T>(response);
      if (!isApiSuccess(response, json)) {
        setFeedback({ tone: "error", message: getApiErrorMessage(json, "操作失敗"), conflict: method === "PATCH" && response.status === 409 });
        return;
      }
      setFeedback({ tone: "success", message: success });
      const version = (json.data as { updatedAt?: string } | null)?.updatedAt;
      if (version) setUpdatedAt(version);
      router.refresh();
      return json.data;
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "操作失敗") });
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  }

  async function save() {
    // 只送有變動的欄位，避免覆寫他人剛改過的另一個欄位
    const changes = { ...(status !== saved.status ? { status } : {}), ...(note !== saved.note ? { note } : {}) };
    if (Object.keys(changes).length === 0) return;
    if (await call("PATCH", { ...changes, updatedAt }, "已儲存")) setSaved({ status, note });
  }

  async function markRead() {
    if (!(await call("PATCH", { markRead: true, updatedAt }, "已標記為處理中"))) return;
    setStatus("READ");
    setSaved((previous) => ({ ...previous, status: "READ" }));
  }

  async function remove() {
    if (await call("DELETE", undefined, "已刪除")) router.push("/admin/inquiries");
  }

  async function resend() {
    const result = await call<{ notifyStatus: NotifyStatus }>("POST", undefined, "通知已重寄", "/notify");
    if (!result?.notifyStatus) return;
    if (result.notifyStatus !== "SENT") setFeedback({ tone: "error", message: "通知重寄失敗，請確認寄信設定後再試" });
    // 先前已寄出的紀錄不因這次失敗改變
    setNotifyStatus((current) => (current === "SENT" ? current : result.notifyStatus));
  }

  const facts: Array<[string, string]> = [
    ["聯絡識別碼", inquiry.id], ["稱呼", inquiry.name], ["Email", inquiry.email], ["邀約類型", inquiry.typeName],
    ...inquiry.details.map(({ label, value }): [string, string] => [label, value]),
    ["收件時間", inquiry.receivedAt], ["清除日期", inquiry.purgeDate],
  ];

  return (
    <fieldset disabled={!hydrated} className="min-w-0 space-y-6">
      {feedback ? (
        <AdminFeedback tone={feedback.tone} message={feedback.message} retryLabel="重新載入"
          onRetry={feedback.conflict ? unsaved.reloadDiscardingChanges : undefined} />
      ) : null}
      <section className="admin-card space-y-4 p-5">
        <dl className="grid gap-3 sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-base-300">{label}</dt>
              <dd className="break-all text-primary">{value}</dd>
            </div>
          ))}
        </dl>
        <div>
          <h2 className="text-xs text-base-300">內容</h2>
          <p className="whitespace-pre-wrap break-words text-primary">{inquiry.message}</p>
        </div>
        <a href={mailto(inquiry.email)} className={buttonStyles({ variant: "secondary", size: "sm" })}>寄送 Email</a>
      </section>

      {inquiry.deleted ? (
        <section className="admin-card space-y-3 p-5">
          <p className="text-sm text-base-300">這筆聯絡已刪除，可在 {inquiry.purgeDate} 前還原。</p>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => call("PATCH", { restore: true }, "已還原")}>還原</Button>
        </section>
      ) : (
        <section className="admin-card space-y-4 p-5">
          <label className="grid max-w-xs gap-1 text-sm font-semibold text-primary">
            處理狀態
            <select className="admin-input" value={status} onChange={(event) => setStatus(event.target.value as InquiryStatus)}>
              {INQUIRY_STATUSES.map((value) => <option key={value} value={value}>{INQUIRY_STATUS_LABELS[value]}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold text-primary">
            內部備註
            <textarea className="w-full admin-input" rows={4} maxLength={INQUIRY_LIMITS.note} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => save()}>儲存</Button>
            {saved.status === "UNREAD" ? <Button type="button" variant="secondary" disabled={busy} onClick={() => markRead()}>標記處理中</Button> : null}
            <Button type="button" variant="danger" disabled={busy} onClick={() => setConfirming("delete")}>刪除</Button>
          </div>
          {saved.status === "ARCHIVED" ? <p className="text-sm text-base-300">封存的資料須先改為其他狀態並儲存，才能刪除。</p> : null}
        </section>
      )}

      <section className="admin-card space-y-3 p-5">
        <h2 className="text-sm font-semibold text-primary">管理通知</h2>
        <p className="text-sm text-base-300">{notifyStatus ? NOTIFY_LABELS[notifyStatus] : "尚未寄送通知"}</p>
        {!inquiry.deleted && notificationActive ? (
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setConfirming("resend")}>重寄通知</Button>
        ) : null}
        {!inquiry.deleted && !notificationActive ? <p className="text-sm text-base-300">通知未啟用，無法重寄。</p> : null}
      </section>

      <IrreversibleNotice>這筆聯絡將在 {inquiry.purgeDate} 永久清除，無法復原。</IrreversibleNotice>

      <ConfirmationDialog open={confirming === "delete"} title="確認刪除聯絡"
        description={IRREVERSIBLE_NOTICES.deleteInquiry(inquiry.purgeDate)}
        confirmLabel="確認刪除" pending={busy} onConfirm={() => remove()} onCancel={() => setConfirming(null)} />
      <ConfirmationDialog open={confirming === "resend"} title="確認重寄通知"
        description={IRREVERSIBLE_NOTICES.resendNotification}
        confirmLabel="確認重寄" pending={busy} onConfirm={() => resend()} onCancel={() => setConfirming(null)} />
      {unsaved.dialog}
    </fieldset>
  );
}
