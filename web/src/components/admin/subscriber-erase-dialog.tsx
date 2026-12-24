"use client";

import { useState } from "react";
import { AdminDialog } from "@/components/admin/admin-dialog";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { IRREVERSIBLE_NOTICES, IrreversibleNotice } from "@/components/admin/irreversible-notice";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { normalizeNewsletterSubscriptionEmail, type NewsletterSubscriptionStatus } from "@/modules/newsletter/client";

type Props = {
  subscriber: { id: string; email: string; status: NewsletterSubscriptionStatus };
  /** `stale`：曾送出但未成功，呼叫端應重新讀取名單。 */
  onClose: (stale: boolean) => void;
  onErased: () => void;
};

/** 永久刪除的確認視窗：須輸入該筆 Email；已取消者另外確認當事人要求。失敗時保留輸入內容。 */
export function SubscriberEraseDialog({ subscriber, onClose, onErased }: Props) {
  const [email, setEmail] = useState("");
  const [confirmedRequest, setConfirmedRequest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 名單載入後才取消訂閱時，由伺服器的回應要求補上確認
  const [serverRequiresRequest, setServerRequiresRequest] = useState(false);
  const [stale, setStale] = useState(false);
  const needsRequest = subscriber.status === "UNSUBSCRIBED" || serverRequiresRequest;
  const close = () => onClose(stale);
  const matches = normalizeNewsletterSubscriptionEmail(email) === normalizeNewsletterSubscriptionEmail(subscriber.email);
  const ready = matches && (!needsRequest || confirmedRequest) && !busy;

  async function erase() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/subscribers/${subscriber.id}`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, confirmedRequest }),
      });
      const result = await parseApiResponse<{ erased: boolean }>(response);
      if (isApiSuccess(response, result)) return onErased();
      if (!result.success && result.code === "CONFIRMATION_REQUIRED") setServerRequiresRequest(true);
      setStale(true);
      setError(getApiErrorMessage(result, "刪除失敗，請稍後再試"));
    } catch {
      setError("刪除失敗，請稍後再試");
    }
    setBusy(false);
  }

  return (
    <AdminDialog open title="永久刪除訂閱者個資" onClose={close} dismissible={!busy}>
      <form
        className="mt-3 space-y-3 text-sm text-primary"
        onSubmit={(event) => { event.preventDefault(); void erase(); }}
      >
        <IrreversibleNotice>{IRREVERSIBLE_NOTICES.eraseSubscriber}</IrreversibleNotice>
        <p className="break-all">要刪除的訂閱者：{subscriber.email}</p>
        <label className="grid gap-1 font-semibold">
          輸入此訂閱者的 Email 以確認
          <input type="text" inputMode="email" autoComplete="off" value={email} disabled={busy}
            onChange={(event) => setEmail(event.target.value)} className="min-h-11 admin-input text-base font-normal" />
        </label>
        {needsRequest ? (
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input type="checkbox" checked={confirmedRequest} disabled={busy} onChange={(event) => setConfirmedRequest(event.target.checked)} />
            當事人已提出刪除要求
          </label>
        ) : null}
        {error ? <AdminFeedback tone="error" message={error} /> : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={close} disabled={busy}>取消</Button>
          <Button type="submit" variant="danger" disabled={!ready}>永久刪除</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
