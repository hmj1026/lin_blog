"use client";

import { useState } from "react";
import { CoverUploader } from "@/components/admin/post-form/cover-uploader";
import { CLASSIC_COPY_DEFAULTS } from "@/lib/frontend/classic-copy";
import type { SiteSettingRecord } from "@/modules/site-settings";
import { AdminFeedback } from "./admin-feedback";
import { RevisionHistory } from "./revision-history";
import { SettingsFormActions } from "./settings-form-actions";
import { useSettingsFields } from "./use-settings-fields";

export type ClassicCopyValues = Pick<SiteSettingRecord,
  "heroBadge" | "heroTitle" | "heroSubtitle" | "heroImage" | "featuredTitle" | "featuredDesc" | "categoriesTitle"
  | "categoriesDesc" | "latestTitle" | "latestDesc">;

type TextKey = Exclude<keyof ClassicCopyValues, "heroImage">;
type CopyField = { key: TextKey; label: string; multiline?: boolean };

const HERO: CopyField[] = [
  { key: "heroBadge", label: "Hero Badge 文字" },
  { key: "heroTitle", label: "Hero 主標題" },
  { key: "heroSubtitle", label: "Hero 副標題", multiline: true },
];

const SECTIONS: Array<[heading: string, fields: CopyField[]]> = [
  ["Featured（熱門精選）", [
    { key: "featuredTitle", label: "熱門精選標題" },
    { key: "featuredDesc", label: "熱門精選說明", multiline: true },
  ]],
  ["Categories（分類）", [
    { key: "categoriesTitle", label: "分類區塊標題" },
    { key: "categoriesDesc", label: "分類區塊說明", multiline: true },
  ]],
  ["Latest（最新文章）", [
    { key: "latestTitle", label: "最新文章區塊標題" },
    { key: "latestDesc", label: "最新文章區塊說明", multiline: true },
  ]],
];

/** 經典版首頁的主視覺與區塊文案；儲存即公開。`active` 表示目前啟用的是經典版。 */
export function ClassicCopyForm({ initialSettings, active }: { initialSettings: ClassicCopyValues; active: boolean }) {
  const form = useSettingsFields(initialSettings);
  // 正在編輯的欄位清空時保持空白，方便直接輸入；離開後顯示前台實際使用的預設文字
  const [editing, setEditing] = useState<TextKey | null>(null);

  const field = ({ key, label, multiline }: CopyField) => {
    const stored = form.settings[key];
    const fallback = CLASSIC_COPY_DEFAULTS[key];
    const props = {
      className: "mt-1 block w-full admin-input font-normal",
      value: editing === key ? stored ?? fallback : stored || fallback,
      placeholder: fallback,
      onFocus: () => setEditing(key),
      onBlur: () => setEditing(null),
      onChange: (event: { target: { value: string } }) => form.updateSetting(key, event.target.value),
    };
    return (
      <label key={key} className="block text-sm font-semibold text-primary">
        {label}
        {multiline ? <textarea rows={2} {...props} /> : <input type="text" {...props} />}
      </label>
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
      <p className="text-sm text-base-300">欄位顯示的是前台使用的內容；清空後儲存，前台改用預設文字與預設圖片。</p>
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
      <SettingsFormActions form={form} saveLabel="儲存經典版文案" cancelLabel="取消經典版變更" />
    </section>
  );
}
