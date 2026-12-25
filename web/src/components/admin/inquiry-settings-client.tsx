"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import { DEFAULT_SUCCESS_MESSAGE, INQUIRY_LIMITS } from "@/modules/inquiries/client";
import type { FormUnavailableReason, NotificationInactiveReason } from "@/modules/inquiries";

export type InquirySettingsValues = {
  showContact: boolean;
  contactTitle: string;
  contactDesc: string;
  showContactForm: boolean;
  contactSuccessMessage: string;
  inquiryNotifyEnabled: boolean;
};

const FORM_REASONS: Record<FormUnavailableReason, string> = {
  "contact-page-off": "聯絡頁未發布",
  "form-off": "表單開關未開啟",
  "no-enabled-type": "沒有啟用中的邀約類型",
  "captcha-not-configured": "尚未完成 reCAPTCHA 設定",
};
const NOTIFY_REASONS: Record<NotificationInactiveReason, string> = {
  "switch-off": "通知開關未開啟",
  "no-recipient": "未設定管理通知信箱",
  "mail-not-configured": "尚未完成寄信服務設定",
};

function Reasons({ title, reasons }: { title: string; reasons: string[] }) {
  if (reasons.length === 0) return null;
  return (
    <div role="note" className="rounded-lg border border-warning-line bg-warning-soft p-3 text-sm text-warning">
      <p>{title}</p>
      <ul className="list-disc pl-5">{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
    </div>
  );
}

export function InquirySettingsClient({ initial, formReasons, notificationReasons, hasNotifyEmail }: {
  initial: InquirySettingsValues;
  formReasons: FormUnavailableReason[];
  notificationReasons: NotificationInactiveReason[];
  hasNotifyEmail: boolean;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState(initial);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const changed = (Object.keys(values) as Array<keyof InquirySettingsValues>).filter((key) => values[key] !== saved[key]);
  const unsaved = useUnsavedChanges(changed.length > 0);
  const set = <K extends keyof InquirySettingsValues>(key: K, value: InquirySettingsValues[K]) =>
    setValues((previous) => ({ ...previous, [key]: value }));

  async function save() {
    if (changed.length === 0) return;
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/inquiries/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(changed.map((key) => [key, values[key]]))),
      });
      const json = await parseApiResponse(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "儲存失敗"));
      setSaved(values);
      setFeedback({ tone: "success", message: "已儲存" });
      router.refresh();
    } catch (error) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "儲存失敗") });
    }
  }

  const checkbox = (key: "showContact" | "showContactForm" | "inquiryNotifyEnabled", label: string) => (
    <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
      <input type="checkbox" checked={values[key]} onChange={(event) => set(key, event.target.checked)} />
      {label}
    </label>
  );

  return (
    <fieldset disabled={!hydrated} className="min-w-0 space-y-6">
      {feedback ? <AdminFeedback {...feedback} /> : null}
      <section className="admin-card space-y-3 p-5">
        <h2 className="font-semibold text-primary">聯絡頁</h2>
        {checkbox("showContact", "發布聯絡我頁面")}
        <label className="grid gap-1 text-sm font-semibold text-primary">
          聯絡頁標題
          <input className="w-full admin-input" maxLength={200} placeholder="合作聯絡" value={values.contactTitle} onChange={(event) => set("contactTitle", event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-semibold text-primary">
          聯絡頁說明
          <textarea className="w-full admin-input" rows={3} maxLength={2000} value={values.contactDesc} onChange={(event) => set("contactDesc", event.target.value)} />
        </label>
      </section>

      <section className="admin-card space-y-3 p-5">
        <h2 className="font-semibold text-primary">合作聯絡表單</h2>
        <Reasons title="訪客目前看不到表單，原因：" reasons={formReasons.map((reason) => FORM_REASONS[reason])} />
        {checkbox("showContactForm", "啟用合作聯絡表單")}
        <label className="grid gap-1 text-sm font-semibold text-primary">
          送出成功訊息
          <textarea className="w-full admin-input" rows={3} maxLength={INQUIRY_LIMITS.successMessage} placeholder={DEFAULT_SUCCESS_MESSAGE}
            value={values.contactSuccessMessage} onChange={(event) => set("contactSuccessMessage", event.target.value)} />
        </label>
      </section>

      <section className="admin-card space-y-3 p-5">
        <h2 className="font-semibold text-primary">新聯絡通知</h2>
        <Reasons title="目前不會寄送通知，原因：" reasons={notificationReasons.map((reason) => NOTIFY_REASONS[reason])} />
        {checkbox("inquiryNotifyEnabled", "收到新聯絡時寄 Email 通知")}
        <p className="text-sm text-base-300">
          管理通知信箱{hasNotifyEmail ? "已設定" : "未設定"}。通知只含邀約類型、收件時間與後台連結。{" "}
          <Link href="/admin/settings" className="underline underline-offset-4">到站點設定修改</Link>
        </p>
      </section>

      <Button type="button" onClick={() => save()}>儲存設定</Button>
      {unsaved.dialog}
    </fieldset>
  );
}
