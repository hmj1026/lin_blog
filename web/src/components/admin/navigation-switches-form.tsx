"use client";

import { Button } from "@/components/ui/button";
import type { SiteSettingRecord } from "@/modules/site-settings";
import { AdminFeedback } from "./admin-feedback";
import { useSettingsFields } from "./use-settings-fields";

export type NavigationSwitchValues = Pick<SiteSettingRecord, "showBlogLink" | "showAbout">;

const SWITCHES = [
  ["showBlogLink", "文章總覽：顯示在導覽"],
  ["showAbout", "關於我：公開頁面並顯示在導覽"],
] as const;

/** 文章總覽與關於我的開關；儲存即生效，不經首頁草稿。 */
export function NavigationSwitchesForm({ initialSettings }: { initialSettings: NavigationSwitchValues }) {
  const form = useSettingsFields(initialSettings);

  return (
    <section id="navigation-switches" aria-labelledby="navigation-switches-heading" className="space-y-3 admin-card p-5">
      <h2 id="navigation-switches-heading" className="text-lg font-semibold text-primary">導覽開關</h2>
      <p className="text-sm text-base-300">
        儲存後立即生效，沒有草稿，適用所有版型。「關於我」同時決定頁面是否公開：關閉「關於我」後 /about 回應 404。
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
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={form.saving || !form.dirty} onClick={() => form.save()}>
          {form.saving ? "儲存中..." : "儲存導覽開關"}
        </Button>
        {form.dirty ? <Button type="button" variant="ghost" disabled={form.saving} onClick={form.requestCancel}>取消導覽開關變更</Button> : null}
        <p role="status" className="text-sm text-base-300">{form.dirty ? "有未儲存變更" : form.message}</p>
      </div>
      {form.unsaved.dialog}
    </section>
  );
}
