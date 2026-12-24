"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { HOME_SECTION_LABELS, NAV_ITEM_PATHS, type Homepage, type HomeSection, type NavItemSetting } from "@/modules/site-appearance/client";
import { AdminFeedback } from "../admin-feedback";
import { RevisionHistory } from "../revision-history";
import { useUnsavedChanges } from "../use-unsaved-changes";
import { MoveButtons } from "./move-buttons";
import { SectionFields, type Choices } from "./section-fields";

/** 首頁區塊與導覽共用一次儲存，失敗時保留輸入。 */
export function HomepageEditor({ initial, ...choices }: Choices & { initial: Homepage }) {
  const [sections, setSections] = useState(initial.sections);
  const [navItems, setNavItems] = useState(initial.navItems);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string }>();

  const [saved, setSaved] = useState({ sections: initial.sections, navItems: initial.navItems });
  const changed = JSON.stringify({ sections, navItems }) !== JSON.stringify(saved);
  const unsaved = useUnsavedChanges(changed);

  /** 還原為上次儲存的內容。 */
  function discard() {
    setSections(saved.sections);
    setNavItems(saved.navItems);
    setFeedback(undefined);
  }

  /** 調整區塊順序後清除上次儲存的提示。 */
  function reorderSections(next: HomeSection[]) {
    setFeedback(undefined);
    setSections(next);
  }

  /** 調整導覽順序後清除上次儲存的提示。 */
  function reorderNavigation(next: NavItemSetting[]) {
    setFeedback(undefined);
    setNavItems(next);
  }

  /** 略過全空的連結列，保留管理者刻意清空的文案。 */
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || navItems.some(item => !item.label.trim())) return;
    setSaving(true);
    setFeedback(undefined);
    try {
      const payload = {
        sections: sections.map(section => ({
          ...section, links: section.links.filter(link => link.label.trim() || link.href.trim()),
        })),
        navItems,
      };
      const res = await fetch("/api/site-appearance/homepage", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const json = await parseApiResponse<Homepage>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "儲存首頁設定失敗"));
      setSections(json.data.sections);
      setNavItems(json.data.navItems);
      setSaved({ sections: json.data.sections, navItems: json.data.navItems });
      setFeedback({ tone: "success", message: "已儲存首頁設定" });
    } catch (error) {
      setFeedback({ tone: "error", message: error instanceof Error ? error.message : "儲存首頁設定失敗" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4 text-primary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">首頁區塊</h2>
        <RevisionHistory resource="homepage" name="首頁設定" unsaved={changed} onReload={unsaved.reloadDiscardingChanges} />
      </div>
      <p>只影響編輯風版型，可在啟用前先準備並預覽。儲存後即可預覽變更。</p>
      <fieldset disabled={saving} className="min-w-0 space-y-4 text-sm [&_label]:block [&_input:not([type=checkbox]):not([type=file])]:block [&_input:not([type=checkbox])]:w-full [&_input]:rounded-lg [&_input]:border [&_input]:border-control [&_input]:p-2 [&_textarea]:block [&_textarea]:w-full [&_textarea]:rounded-lg [&_textarea]:border [&_textarea]:border-control [&_textarea]:p-2">
        {sections.map((section, index) => {
          const name = HOME_SECTION_LABELS[section.key];
          /** 依固定識別碼更新，避免排序後寫入錯誤項目。 */
          const update = (patch: Partial<HomeSection>) => {
            setFeedback(undefined);
            setSections(previous => previous.map(item => item.key === section.key ? { ...item, ...patch } : item));
          };
          return (
            <section key={section.key} aria-label={name} className="space-y-4 admin-card p-5">
              <div className="flex flex-wrap items-center gap-4">
                <h3 className="mr-auto text-lg font-semibold">{name}</h3>
                <label><input type="checkbox" aria-label={"顯示" + name} checked={section.enabled}
                  onChange={e => update({ enabled: e.target.checked })} /> 顯示</label>
                <MoveButtons name={name} items={sections} index={index} onChange={reorderSections} />
              </div>
              <SectionFields {...choices} section={section} update={update} />
            </section>
          );
        })}
        <h2 className="text-xl font-semibold">導覽項目</h2>
        {navItems.map((item, index) => {
          const path = NAV_ITEM_PATHS[item.key];
          /** 依固定識別碼更新，避免排序後寫入錯誤項目。 */
          const update = (patch: Partial<NavItemSetting>) => {
            setFeedback(undefined);
            setNavItems(previous => previous.map(nav => nav.key === item.key ? { ...nav, ...patch } : nav));
          };
          return (
            <div key={item.key} className="flex flex-wrap items-center gap-4 rounded-lg border border-line bg-surface p-4">
              <label className="grow">{path} 導覽名稱
                <input required maxLength={20} value={item.label} aria-invalid={!item.label.trim()} onChange={e => update({ label: e.target.value })} />
                {!item.label.trim() && <span role="alert" className="text-danger">導覽名稱必填</span>}
              </label>
              {item.key === "blog" || item.key === "about"
                ? <p>由<Link href="/admin/settings" className="underline">站點設定</Link>控制</p>
                : <label><input type="checkbox" aria-label={"顯示" + path} checked={item.enabled}
                    onChange={e => update({ enabled: e.target.checked })} /> 顯示（頁面未發布時不會顯示）</label>}
              <MoveButtons name={item.label || path} items={navItems} index={index} onChange={reorderNavigation} />
            </div>
          );
        })}
      </fieldset>
      {feedback && <AdminFeedback {...feedback} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={saving}>{saving ? "儲存中…" : "儲存首頁設定"}</Button>
        {changed ? <Button type="button" variant="ghost" disabled={saving} onClick={() => unsaved.requestDiscard(discard)}>取消變更</Button> : null}
      </div>
      {unsaved.dialog}
    </form>
  );
}
