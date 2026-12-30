"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import {
  fillAddedFields, HOMEPAGE_LAYOUTS, HOME_SECTION_LABELS, isBlankSection, NAV_ITEM_PATHS, publicPageSwitches, SITE_LAYOUT_REGISTRY,
  type Homepage, type HomeSection, type HomeSectionKey, type NavItemKey, type NavItemSetting, type PageSwitches, type SiteLayout,
} from "@/modules/site-appearance/client";
import { DraftPreview } from "../draft-preview";
import { DraftToolbar } from "../draft-toolbar";
import { DraftWorkspace } from "../draft-workspace";
import { RevisionHistory } from "../revision-history";
import { useDraft, type DraftState } from "../use-draft";
import { MoveButtons } from "./move-buttons";
import { SectionFields, type Choices } from "./section-fields";

/** 由頁面開關控制的導覽項目。文章總覽與關於我沒有另外的顯示選項。 */
const NAV_SWITCHES: Partial<Record<NavItemKey, { key: keyof PageSwitches; label: string }>> = {
  blog: { key: "showBlogLink", label: "文章總覽：顯示在導覽" },
  about: { key: "showAbout", label: "關於我：公開頁面並顯示在導覽" },
  cases: { key: "showCases", label: "實戰案例：公開案例頁" },
};

/** 決定頁面能否開啟的開關，以及切換後的影響。 */
const PAGE_EFFECTS = {
  showAbout: {
    opened: "「關於我」（/about）會公開。",
    closed: "「關於我」（/about）會回應 404，導覽不再列出。",
  },
  showCases: {
    opened: "「實戰案例」的列表與已發布的案例會公開。",
    closed: "「實戰案例」的列表與內頁會回應 404，導覽、搜尋、網站地圖與首頁精選案例不再列出。",
  },
};

/** 比對公開的值，說明這次發布會公開或關閉哪些頁面；開關可能由沒有發布權限的人修改。 */
function describePageChanges(published: PageSwitches, next: PageSwitches) {
  return (["showAbout", "showCases"] as const)
    .filter((key) => published[key] !== next[key])
    .map((key) => PAGE_EFFECTS[key][next[key] ? "opened" : "closed"]).join("");
}

/** 首頁區塊與導覽的草稿；停止編輯後自動儲存，發布後才公開。 */
export function HomepageEditor({ initial, draft, publicRevision, canPublish, previewLayout, ...choices }: Omit<Choices, "casesClosed"> & {
  initial: Homepage;
  draft: DraftState<Homepage>;
  publicRevision: number;
  canPublish: boolean;
  previewLayout?: SiteLayout;
}) {
  const [sections, setSections] = useState(() => fillAddedFields(draft?.content ?? initial).sections);
  const [navItems, setNavItems] = useState((draft?.content ?? initial).navItems);
  const [switches, setSwitches] = useState(() => publicPageSwitches(draft?.content ?? initial));
  const router = useRouter();
  const [openKey, setOpenKey] = useState<HomeSectionKey | null>(null);
  const form = useRef<HTMLFieldSetElement>(null);
  // 略過全空的連結列與沒有圖片的專用封面，保留管理者刻意清空的文案
  const content = {
    sections: sections.map((section) => ({
      ...section,
      links: section.links.filter((link) => link.label.trim() || link.href.trim()),
      coverOverrides: section.coverOverrides.filter((cover) => cover.image),
    })),
    navItems,
    ...switches,
  };
  // 側欄的啟用標記與 initial（目前公開的內容）由伺服器端產生
  const state = useDraft({ page: "homepage", content, draft, publicRevision, onPublicChanged: () => router.refresh() });
  const first = previewLayout && HOMEPAGE_LAYOUTS.includes(previewLayout) ? previewLayout : HOMEPAGE_LAYOUTS[0];
  const layouts = [first, ...HOMEPAGE_LAYOUTS.filter((key) => key !== first)]
    .map((key) => ({ key, label: SITE_LAYOUT_REGISTRY[key].label }));

  /** 一次只展開一個區塊；上方的區塊收合時版面會位移，讓點選的區塊留在畫面內。 */
  function toggle(key: HomeSectionKey, section: HTMLElement | null) {
    flushSync(() => setOpenKey(openKey === key ? null : key));
    section?.scrollIntoView({ block: "nearest" });
  }

  /** 找出第一個未填好的欄位，展開所在區塊並移過去。 */
  function validate() {
    const field = form.current?.querySelector<HTMLInputElement>("input:invalid, textarea:invalid, select:invalid");
    if (!field) return true;
    const key = field.closest<HTMLElement>("[data-section]")?.dataset.section as HomeSectionKey | undefined;
    if (key) flushSync(() => setOpenKey(key));
    field.checkValidity();
    field.focus();
    field.reportValidity();
    return false;
  }

  return (
    <div className="space-y-4 text-primary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">首頁區塊</h2>
        <RevisionHistory resource="homepage" name="首頁設定" unsaved={state.dirty} draft={{ revision: state.revision }}
          onReload={state.unsaved.reloadDiscardingChanges} />
      </div>
      <p>只影響使用共用首頁設定的版型。編輯會自動儲存為草稿，發布後訪客才看得到。按「編輯」展開區塊的欄位。</p>
      <DraftToolbar draft={state} canPublish={canPublish} validate={validate}
        publishWarning={describePageChanges(publicPageSwitches(initial), switches)} />
      <DraftWorkspace preview={<DraftPreview page="homepage" version={state.version} layouts={layouts} />}>
        <fieldset ref={form} disabled={!state.hydrated} className="min-w-0 space-y-4 text-sm [&_label]:block [&_input:not([type=checkbox]):not([type=file])]:block [&_input:not([type=checkbox])]:w-full [&_input]:rounded-lg [&_input]:border [&_input]:border-control [&_input]:p-2 [&_textarea]:block [&_textarea]:w-full [&_textarea]:rounded-lg [&_textarea]:border [&_textarea]:border-control [&_textarea]:p-2">
          {sections.map((section, index) => {
            const name = HOME_SECTION_LABELS[section.key];
            /** 依固定識別碼更新，避免排序後寫入錯誤項目。 */
            const update = (patch: Partial<HomeSection>) => (
              setSections((previous) => previous.map((item) => item.key === section.key ? { ...item, ...patch } : item))
            );
            return (
              <section key={section.key} data-section={section.key} aria-label={name} className="scroll-mt-20 space-y-4 admin-card p-5">
                <div className="flex flex-wrap items-center gap-4">
                  <h3 className="mr-auto text-lg font-semibold">{name}</h3>
                  <label><input type="checkbox" aria-label={"顯示" + name} checked={section.enabled}
                    onChange={(e) => update({ enabled: e.target.checked })} /> 顯示</label>
                  <MoveButtons name={name} items={sections} index={index} onChange={setSections} />
                  <Button type="button" size="sm" variant="secondary" aria-label={`${openKey === section.key ? "收合" : "編輯"}${name}`} aria-expanded={openKey === section.key}
                    aria-controls={`section-${section.key}`} onClick={(event) => toggle(section.key, event.currentTarget.closest("section"))}>
                    {openKey === section.key ? "收合" : "編輯"}
                  </Button>
                </div>
                {section.enabled && isBlankSection(section) && <p className="text-warning">沒有任何文字或圖片，前台不會顯示這個區塊。</p>}
                {/* 收合時仍保留欄位：未完成的搜尋與本次上傳的原圖不會遺失，發布檢查也找得到 */}
                <div id={`section-${section.key}`} hidden={openKey !== section.key} className={openKey === section.key ? "space-y-4" : ""}>
                  <SectionFields {...choices} casesClosed={!switches.showCases} section={section} update={update} />
                </div>
              </section>
            );
          })}
          <div id="navigation-switches" className="scroll-mt-20 space-y-1">
            <h2 className="text-xl font-semibold">導覽項目</h2>
            <p>文章總覽、關於我與實戰案例的開關適用所有版型，發布後生效。經典版的頁首不在草稿預覽中，也沒有實戰案例連結。</p>
          </div>
          {navItems.map((item, index) => {
            const path = NAV_ITEM_PATHS[item.key];
            const pageSwitch = NAV_SWITCHES[item.key];
            /** 依固定識別碼更新，避免排序後寫入錯誤項目。 */
            const update = (patch: Partial<NavItemSetting>) => (
              setNavItems((previous) => previous.map((nav) => nav.key === item.key ? { ...nav, ...patch } : nav))
            );
            return (
              <div key={item.key} className="flex flex-wrap items-center gap-4 rounded-lg border border-line bg-surface p-4">
                <label className="grow">{path} 導覽名稱
                  <input required pattern=".*\S.*" maxLength={20} value={item.label} aria-invalid={!item.label.trim()} onChange={(e) => update({ label: e.target.value })} />
                  {!item.label.trim() && <span role="alert" className="text-danger">導覽名稱必填</span>}
                </label>
                {pageSwitch && <label><input type="checkbox" checked={switches[pageSwitch.key]}
                  onChange={(e) => setSwitches((previous) => ({ ...previous, [pageSwitch.key]: e.target.checked }))} /> {pageSwitch.label}</label>}
                {item.key !== "blog" && item.key !== "about" && <label><input type="checkbox" aria-label={"顯示" + path} checked={item.enabled}
                      onChange={(e) => update({ enabled: e.target.checked })} /> 顯示在導覽（頁面未發布時不會顯示）</label>}
                <MoveButtons name={item.label || path} items={navItems} index={index} onChange={setNavItems} />
              </div>
            );
          })}
        </fieldset>
      </DraftWorkspace>
    </div>
  );
}
