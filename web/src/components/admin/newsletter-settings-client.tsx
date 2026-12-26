"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { IRREVERSIBLE_NOTICES, IrreversibleNotice } from "@/components/admin/irreversible-notice";
import type { SiteSettingRecord } from "@/modules/site-settings";
import { MIN_DEFERRED_RETENTION_DAYS, MAX_DEFERRED_RETENTION_DAYS, NEWSLETTER_COPY_LIMITS, validateNewsletterBudgets } from "@/modules/newsletter/client";

type Settings = Pick<SiteSettingRecord, "showNewsletter" | "newsletterEmailEnabled" | "newsletterRetentionDays" | "newsletterDailyLimit" | "newsletterMonthlyLimit" | "newsletterBackfillDailyLimit">
  & Partial<Pick<SiteSettingRecord, keyof typeof NEWSLETTER_COPY_LIMITS>>;

const COPY_FIELDS = [
  ["newsletterTitle", "訂閱區塊標題", "留空時顯示「訂閱電子報」。"],
  ["newsletterDesc", "訂閱區塊說明", "顯示在寄送頻率說明之前；留空時不顯示。"],
  ["newsletterConfirmHint", "確認信提示", "寄信可用時，接在申請送出後的訊息之後；例如提醒讀者查看垃圾信匣。"],
] as const;
type Props = { initialSettings: Settings; canConfigure: boolean };

/** 訂閱管理中的獨立開關；伺服器再次驗證權限，表單只提交變更欄位。 */
export function NewsletterSettingsClient({ initialSettings, canConfigure }: Props) {
  const router = useRouter();
  const [settings, setSettings] = useState(initialSettings);
  const [saved, setSaved] = useState(initialSettings);
  const [confirmingRetention, setConfirmingRetention] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "error" | "success"; message: string } | null>(null);
  const changedKeys = (Object.keys(saved) as Array<keyof Settings>).filter((key) => settings[key] !== saved[key]);
  const changed = changedKeys.length > 0;
  const unsaved = useUnsavedChanges(changed);
  // hydration 完成前輸入不會被 React 接手，一律停用
  const hydrated = useHydrated();
  const locked = !hydrated || !canConfigure || saving;

  /** 儲存成功才更新基準，失敗保留編輯值供重試。 */
  async function save(confirmed = false) {
    if (!canConfigure || saving || !changed) return;
    if (!Number.isInteger(settings.newsletterRetentionDays) || settings.newsletterRetentionDays < MIN_DEFERRED_RETENTION_DAYS || settings.newsletterRetentionDays > MAX_DEFERRED_RETENTION_DAYS) {
      setFeedback({ tone: "error", message: "保存天數必須是 30–365 天的整數" });
      return;
    }
    const budgetError = validateNewsletterBudgets(settings);
    if (budgetError) { setFeedback({ tone: "error", message: budgetError }); return; }
    if (settings.newsletterRetentionDays < saved.newsletterRetentionDays && !confirmed) {
      setConfirmingRetention(true);
      return;
    }
    setConfirmingRetention(false);
    setSaving(true);
    setFeedback(null);
    try {
      const payload = Object.fromEntries(changedKeys.map((key) => [key, settings[key]]));
      const response = await fetch("/api/admin/subscribers/settings", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await parseApiResponse<Settings>(response);
      if (!isApiSuccess(response, result)) throw new Error("設定儲存失敗，請稍後重試");
      setSettings(result.data);
      setSaved(result.data);
      setFeedback({ tone: "success", message: "訂閱設定已儲存" });
      router.refresh();
    } catch {
      setFeedback({ tone: "error", message: "設定儲存失敗，請稍後重試" });
    } finally {
      setSaving(false);
    }
  }

  return <section aria-label="訂閱服務設定" className="space-y-4 admin-card p-5">
    <h2 className="text-lg font-semibold text-primary">訂閱服務設定</h2>
    <fieldset disabled={locked} className="space-y-3">
      <legend className="sr-only">收集與寄信開關</legend>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-primary">
        <input type="checkbox" checked={settings.showNewsletter} onChange={(event) => setSettings({ ...settings, showNewsletter: event.target.checked })} />
        接受訂閱申請
      </label>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-primary">
        <input type="checkbox" checked={settings.newsletterEmailEnabled} onChange={(event) => setSettings({ ...settings, newsletterEmailEnabled: event.target.checked })} />
        允許寄送訂閱服務信件
      </label>
      <label className="grid justify-items-start gap-2 text-sm text-primary">
        <span>延後申請保存天數</span>
        <input type="number" min={MIN_DEFERRED_RETENTION_DAYS} max={MAX_DEFERRED_RETENTION_DAYS} step={1} value={Number.isNaN(settings.newsletterRetentionDays) ? "" : settings.newsletterRetentionDays} onChange={(event) => setSettings({ ...settings, newsletterRetentionDays: event.target.value === "" ? NaN : Number(event.target.value) })} className="block min-h-11 rounded-lg border border-control bg-transparent px-3" />
      </label>
      <p className="text-sm text-base-300">30–365 天，只影響新申請；不會延長既有輪次的保存期限。</p>
      {([["newsletterDailyLimit", "全站每日預算"], ["newsletterMonthlyLimit", "全站每月預算"], ["newsletterBackfillDailyLimit", "補寄每日預算"]] as const).map(([key, label]) => <label key={key} className="grid justify-items-start gap-2 text-sm text-primary">
        <span>{label}</span>
        <input type="number" min={1} max={2147483647} step={1} value={Number.isNaN(settings[key]) ? "" : settings[key]} onChange={(event) => setSettings({ ...settings, [key]: event.target.value === "" ? NaN : Number(event.target.value) })} className="block min-h-11 rounded-lg border border-control bg-transparent px-3" />
      </label>)}
      <p className="text-sm text-base-300">日／月預算以 UTC 重置。補寄日預算不得超過全站日預算；調高本地限制不代表服務商帳號已升級，也不包含其他應用或服務商後台的用量。</p>
    </fieldset>
    <fieldset disabled={locked} className="space-y-3">
      <legend className="font-semibold text-primary">訂閱區塊文案</legend>
      {COPY_FIELDS.map(([key, label, help]) => {
        const props = {
          "aria-label": label,
          value: settings[key] ?? "",
          maxLength: NEWSLETTER_COPY_LIMITS[key],
          className: "block w-full admin-input text-base",
          // 清空與未設定相同，不算變更
          onChange: (event: { target: { value: string } }) => setSettings({ ...settings, [key]: event.target.value || null }),
        };
        return <label key={key} className="grid gap-1 text-sm text-primary">
          <span>{label}</span>
          {key === "newsletterDesc" ? <textarea rows={3} {...props} /> : <input type="text" {...props} />}
          <span className="block text-base-300">{help}</span>
        </label>;
      })}
    </fieldset>
    <p className="text-sm leading-6 text-base-300">停止收集會關閉新的公開申請。停止寄信會阻止後續寄送，已有有效連結仍可使用。開啟寄信還需要完整服務設定；不會自動補寄累積申請，後續須手動開始補寄。寄信首次就緒後，改版前的舊申請會開始計算 30 天保存期，之後關閉寄信也不會暫停。</p>
    {canConfigure ? <div className="flex flex-wrap gap-2"><Button type="button" onClick={() => save()} disabled={saving || !changed}>{saving ? "儲存中…" : "儲存訂閱設定"}</Button>{changed ? <Button type="button" variant="ghost" disabled={saving} onClick={() => unsaved.requestDiscard(() => { setSettings(saved); setFeedback(null); })}>取消變更</Button> : null}</div> : <p className="text-sm text-base-300">你可以查看設定；修改需要訂閱服務設定權限。</p>}
    {feedback ? <AdminFeedback {...feedback} /> : null}
    {unsaved.dialog}
    <ConfirmationDialog open={confirmingRetention} title="確認縮短保存期限" confirmLabel="確認縮短"
      description={<IrreversibleNotice>{IRREVERSIBLE_NOTICES.shortenRetention(saved.newsletterRetentionDays, settings.newsletterRetentionDays)}</IrreversibleNotice>}
      onConfirm={() => save(true)} onCancel={() => setConfirmingRetention(false)} />
  </section>;
}
