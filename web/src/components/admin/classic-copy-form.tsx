"use client";

import { Button } from "@/components/ui/button";
import { CoverUploader } from "@/components/admin/post-form/cover-uploader";
import type { SiteSettingRecord } from "@/modules/site-settings";
import { AdminFeedback } from "./admin-feedback";
import { RevisionHistory } from "./revision-history";
import { useSettingsFields } from "./use-settings-fields";

export type ClassicCopyValues = Pick<SiteSettingRecord,
  "heroBadge" | "heroTitle" | "heroSubtitle" | "heroImage" | "featuredTitle" | "featuredDesc" | "categoriesTitle"
  | "categoriesDesc" | "latestTitle" | "latestDesc" | "communityTitle" | "communityDesc">;

type TextKey = Exclude<keyof ClassicCopyValues, "heroImage">;
type CopyField = {
  key: TextKey;
  label: string;
  multiline?: boolean;
  placeholder?: string;
  /** 未設定時前台顯示的文字，直接帶入欄位。 */
  fallback?: string;
};

const HERO: CopyField[] = [
  { key: "heroBadge", label: "Hero Badge 文字", placeholder: "Client-First Blog · 社群驅動" },
  { key: "heroTitle", label: "Hero 主標題", placeholder: "打造以「社群參與」為核心的內容體驗" },
  { key: "heroSubtitle", label: "Hero 副標題", placeholder: "每篇文章都經過設計、敘事與互動的精修...", multiline: true },
];

const SECTIONS: Array<[heading: string, fields: CopyField[]]> = [
  ["Featured（熱門精選）", [
    { key: "featuredTitle", label: "熱門精選標題", fallback: "熱門精選：近期最受討論的文章" },
    { key: "featuredDesc", label: "熱門精選說明", multiline: true, fallback: "從設計到營運的實戰拆解，帶你快速套用到自己的內容與社群場景。" },
  ]],
  ["Categories（分類）", [
    { key: "categoriesTitle", label: "分類區塊標題", fallback: "三大主題，讓內容與社群形成循環" },
    { key: "categoriesDesc", label: "分類區塊說明", multiline: true, fallback: "從策略到設計、從社群到執行，這些分類幫助你快速找到需要的工具與視角。" },
  ]],
  ["Latest（最新文章）", [
    { key: "latestTitle", label: "最新文章區塊標題", fallback: "最新文章" },
    { key: "latestDesc", label: "最新文章區塊說明", multiline: true, fallback: "每篇都附上可落地的步驟、檢查清單與案例，直接帶回你的團隊。" },
  ]],
  ["Community（社群）", [
    { key: "communityTitle", label: "社群區塊標題", fallback: "每週 AMA 與讀者共創" },
    { key: "communityDesc", label: "社群區塊說明", multiline: true, fallback: "提交你的問題，或分享你的執行成果。精選會被收錄進下一篇案例拆解。" },
  ]],
];

/** 經典版首頁的主視覺與區塊文案；儲存即公開。`active` 表示目前啟用的是經典版。 */
export function ClassicCopyForm({ initialSettings, active }: { initialSettings: ClassicCopyValues; active: boolean }) {
  const form = useSettingsFields(initialSettings);

  const field = ({ key, label, multiline, placeholder, fallback }: CopyField) => {
    const props = {
      className: "mt-1 block w-full admin-input font-normal",
      value: form.settings[key] || fallback || "",
      placeholder,
      onChange: (event: { target: { value: string } }) => form.updateSetting(key, event.target.value),
    };
    return (
      <div key={key}>
        <label className="block text-sm font-semibold text-primary">
          {label}
          {multiline ? <textarea rows={2} {...props} /> : <input type="text" {...props} />}
        </label>
        {fallback ? <p className="mt-1 text-xs text-base-300">顯示目前前台使用的值</p> : null}
      </div>
    );
  };

  return (
    <section aria-labelledby="classic-copy-heading" className="space-y-4 admin-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="classic-copy-heading" className="text-xl font-semibold text-primary">經典版專用文案</h2>
        <RevisionHistory resource="site-settings" name="經典版文案" unsaved={form.dirty}
          onReload={form.unsaved.reloadDiscardingChanges} />
      </div>
      <p className="text-sm text-primary">
        只影響經典版首頁。儲存後立即公開，沒有草稿與發布步驟；可由「變更紀錄」比較並還原（變更紀錄與站點設定共用）。
      </p>
      {active ? null : <p className="text-sm text-base-300">目前啟用的不是經典版，修改在切回經典版後才會顯示。</p>}
      {form.error ? <AdminFeedback tone="error" message={form.error} /> : null}
      <fieldset disabled={!form.hydrated} className="min-w-0 space-y-4">
        <legend className="sr-only">經典版主視覺與區塊文案</legend>
        <h3 className="font-semibold text-primary">Hero 區塊</h3>
        {HERO.map(field)}
        <CoverUploader coverImage={form.settings.heroImage || ""} pickerLabel="Hero 圖片"
          onCoverChange={(url) => form.updateSetting("heroImage", url)} onError={form.setError} />
        {SECTIONS.map(([heading, fields]) => (
          <div key={heading} className="space-y-4 border-t border-line pt-4">
            <h3 className="font-semibold text-primary">{heading}</h3>
            {fields.map(field)}
          </div>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={form.saving || !form.dirty} onClick={() => form.save()}>
          {form.saving ? "儲存中..." : "儲存經典版文案"}
        </Button>
        {form.dirty ? <Button type="button" variant="ghost" disabled={form.saving} onClick={form.requestCancel}>取消經典版變更</Button> : null}
        <p role="status" className="text-sm text-base-300">{form.dirty ? "有未儲存變更" : form.message}</p>
      </div>
      {form.unsaved.dialog}
    </section>
  );
}
