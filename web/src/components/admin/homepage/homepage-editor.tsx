"use client";

import { useState } from "react";
import {
  fillAddedFields, HOMEPAGE_LAYOUTS, HOME_SECTION_LABELS, NAV_ITEM_PATHS, SITE_LAYOUT_REGISTRY,
  type Homepage, type HomeSection, type NavItemSetting, type SiteLayout,
} from "@/modules/site-appearance/client";
import { DraftPreview } from "../draft-preview";
import { DraftToolbar } from "../draft-toolbar";
import { RevisionHistory } from "../revision-history";
import { useDraft, type DraftState } from "../use-draft";
import { MoveButtons } from "./move-buttons";
import { SectionFields, type Choices } from "./section-fields";

/** 只靠文字與圖片的區塊，全部留空時前台不顯示。 */
function isBlank({ key, eyebrow, title, description, image }: HomeSection) {
  return (key === "hero" || key === "about") && !(eyebrow || title || description || image);
}

/** 首頁區塊與導覽的草稿；停止編輯後自動儲存，發布後才公開。 */
export function HomepageEditor({ initial, draft, publicRevision, canPublish, previewLayout, ...choices }: Choices & {
  initial: Homepage;
  draft: DraftState<Homepage>;
  publicRevision: number;
  canPublish: boolean;
  previewLayout?: SiteLayout;
}) {
  const [sections, setSections] = useState(() => fillAddedFields(draft?.content ?? initial).sections);
  const [navItems, setNavItems] = useState((draft?.content ?? initial).navItems);
  // 略過全空的連結列與沒有圖片的專用封面，保留管理者刻意清空的文案
  const content = {
    sections: sections.map((section) => ({
      ...section,
      links: section.links.filter((link) => link.label.trim() || link.href.trim()),
      coverOverrides: section.coverOverrides.filter((cover) => cover.image),
    })),
    navItems,
  };
  const state = useDraft({ page: "homepage", content, draft, publicRevision });
  const first = previewLayout && HOMEPAGE_LAYOUTS.includes(previewLayout) ? previewLayout : HOMEPAGE_LAYOUTS[0];
  const layouts = [first, ...HOMEPAGE_LAYOUTS.filter((key) => key !== first)]
    .map((key) => ({ key, label: SITE_LAYOUT_REGISTRY[key].label }));

  return (
    <div className="space-y-4 text-primary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">首頁區塊</h2>
        <RevisionHistory resource="homepage" name="首頁設定" unsaved={state.dirty} draft={{ revision: state.revision }}
          onReload={state.unsaved.reloadDiscardingChanges} />
      </div>
      <p>只影響使用共用首頁設定的版型。編輯會自動儲存為草稿，發布後訪客才看得到。</p>
      <DraftToolbar draft={state} canPublish={canPublish} />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <fieldset disabled={!state.hydrated} className="min-w-0 space-y-4 text-sm [&_label]:block [&_input:not([type=checkbox]):not([type=file])]:block [&_input:not([type=checkbox])]:w-full [&_input]:rounded-lg [&_input]:border [&_input]:border-control [&_input]:p-2 [&_textarea]:block [&_textarea]:w-full [&_textarea]:rounded-lg [&_textarea]:border [&_textarea]:border-control [&_textarea]:p-2">
          {sections.map((section, index) => {
            const name = HOME_SECTION_LABELS[section.key];
            /** 依固定識別碼更新，避免排序後寫入錯誤項目。 */
            const update = (patch: Partial<HomeSection>) => (
              setSections((previous) => previous.map((item) => item.key === section.key ? { ...item, ...patch } : item))
            );
            return (
              <section key={section.key} aria-label={name} className="space-y-4 admin-card p-5">
                <div className="flex flex-wrap items-center gap-4">
                  <h3 className="mr-auto text-lg font-semibold">{name}</h3>
                  <label><input type="checkbox" aria-label={"顯示" + name} checked={section.enabled}
                    onChange={(e) => update({ enabled: e.target.checked })} /> 顯示</label>
                  <MoveButtons name={name} items={sections} index={index} onChange={setSections} />
                </div>
                {section.enabled && isBlank(section) && <p className="text-warning">沒有任何文字或圖片，前台不會顯示這個區塊。</p>}
                <SectionFields {...choices} section={section} update={update} />
              </section>
            );
          })}
          <h2 className="text-xl font-semibold">導覽項目</h2>
          {navItems.map((item, index) => {
            const path = NAV_ITEM_PATHS[item.key];
            /** 依固定識別碼更新，避免排序後寫入錯誤項目。 */
            const update = (patch: Partial<NavItemSetting>) => (
              setNavItems((previous) => previous.map((nav) => nav.key === item.key ? { ...nav, ...patch } : nav))
            );
            return (
              <div key={item.key} className="flex flex-wrap items-center gap-4 rounded-lg border border-line bg-surface p-4">
                <label className="grow">{path} 導覽名稱
                  <input required maxLength={20} value={item.label} aria-invalid={!item.label.trim()} onChange={(e) => update({ label: e.target.value })} />
                  {!item.label.trim() && <span role="alert" className="text-danger">導覽名稱必填</span>}
                </label>
                {item.key === "blog" || item.key === "about"
                  ? canPublish
                    ? <p>由上方的<a href="#navigation-switches" className="underline">導覽開關</a>控制</p>
                    : <p>由管理者在「導覽開關」控制</p>
                  : <label><input type="checkbox" aria-label={"顯示" + path} checked={item.enabled}
                      onChange={(e) => update({ enabled: e.target.checked })} /> 顯示（頁面未發布時不會顯示）</label>}
                <MoveButtons name={item.label || path} items={navItems} index={index} onChange={setNavItems} />
              </div>
            );
          })}
        </fieldset>
        <div className="min-w-0 xl:sticky xl:top-4">
          <DraftPreview page="homepage" version={state.version} layouts={layouts} />
        </div>
      </div>
    </div>
  );
}
