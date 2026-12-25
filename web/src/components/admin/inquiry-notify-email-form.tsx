"use client";

import { useState } from "react";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";

/** 站點設定頁的管理通知信箱；不公開，留空時不寄通知。 */
export function InquiryNotifyEmailForm({ initialEmail }: { initialEmail: string }) {
  const hydrated = useHydrated();
  const [saved, setSaved] = useState(initialEmail);
  const [email, setEmail] = useState(initialEmail);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const unsaved = useUnsavedChanges(email !== saved);

  async function save() {
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/inquiries/settings", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ inquiryNotifyEmail: email.trim() }),
      });
      const json = await parseApiResponse(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "儲存失敗"));
      setSaved(email.trim());
      setEmail(email.trim());
      setFeedback({ tone: "success", message: "已儲存通知信箱" });
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "儲存失敗") });
    }
  }

  return (
    <section className="admin-card space-y-3 p-6">
      <h2 className="font-semibold text-primary">合作聯絡通知</h2>
      <label className="grid max-w-md gap-1 text-sm font-semibold text-primary">
        管理通知信箱
        <input type="email" disabled={!hydrated} className="w-full admin-input" value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <p className="text-sm text-base-300">只用於寄送新聯絡通知，不會公開。留空時不寄通知，通知開關在「合作聯絡」的表單設定。</p>
      {feedback ? <AdminFeedback {...feedback} /> : null}
      <Button type="button" variant="secondary" disabled={!hydrated} onClick={() => save()}>儲存通知信箱</Button>
      {unsaved.dialog}
    </section>
  );
}
