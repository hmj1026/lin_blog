"use client";

import { useRouter } from "next/navigation";
import type { SiteSettingRecord } from "@/modules/site-settings";
import { AdminFeedback } from "./admin-feedback";
import { SettingsFormActions } from "./settings-form-actions";
import { useSettingsFields } from "./use-settings-fields";

export type NavigationSwitchValues = Pick<SiteSettingRecord, "showBlogLink" | "showAbout" | "showCases">;

const SWITCHES = [
  ["showBlogLink", "文章總覽：顯示在導覽"],
  ["showAbout", "關於我：公開頁面並顯示在導覽"],
  ["showCases", "實戰案例：公開案例頁並顯示在導覽"],
] as const;

/** 文章總覽、關於我與實戰案例的開關；儲存即生效，不經首頁草稿。 */
export function NavigationSwitchesForm({ initialSettings }: { initialSettings: NavigationSwitchValues }) {
  const router = useRouter();
  // 側欄的啟用標記由伺服器端產生；重新整理保留其他表單尚未儲存的輸入
  const form = useSettingsFields(initialSettings, { onSaved: () => router.refresh() });

  return (
    <section id="navigation-switches" aria-labelledby="navigation-switches-heading" className="space-y-3 admin-card p-5">
      <h2 id="navigation-switches-heading" className="text-lg font-semibold text-primary">導覽開關</h2>
      <p className="text-sm text-base-300">
        儲存後立即生效，沒有草稿，適用所有版型。「關於我」與「實戰案例」同時決定頁面是否公開：關閉「關於我」後 /about 回應 404；
        關閉「實戰案例」後案例列表與內頁回應 404，導覽、搜尋與網站地圖不再列出，後台資料保留。經典版型的頁首沒有實戰案例連結。
      </p>
      {form.error ? <AdminFeedback tone="error" message={form.error} /> : null}
      <fieldset disabled={!form.hydrated} className="space-y-1">
        <legend className="sr-only">導覽開關</legend>
        {SWITCHES.map(([key, label]) => (
          <label key={key} className="flex min-h-11 items-center gap-3 text-sm text-primary">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={form.settings[key]}
              onChange={(event) => form.updateSetting(key, event.target.checked)} />
            {label}
          </label>
        ))}
      </fieldset>
      <SettingsFormActions form={form} saveLabel="儲存導覽開關" cancelLabel="取消導覽開關變更" />
    </section>
  );
}
