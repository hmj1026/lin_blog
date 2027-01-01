"use client";

import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import {
  defaultArrangement, describeDraftChanges, fillAddedFields, HOMEPAGE_LAYOUTS, HOME_SECTION_FIELDS, HOME_SECTION_LABELS, isBlankSection, isSiteLayout,
  KEYED_LAYOUT_FIELDS, LAYOUT_DRAFT_KEYS, mergeLayoutContent, omitUnchangedLayoutKeys,
  publicPageSwitches, requiresTitle, SITE_LAYOUT_REGISTRY,
  type Homepage, type HomeSection, type HomeSectionKey, type PageSwitches,
} from "@/modules/site-appearance/client";
import type { PreviewTarget, PreviewView } from "@/lib/preview-selection";
import { DraftPreview, type DraftPreviewHandle } from "../draft-preview";
import { DraftToolbar } from "../draft-toolbar";
import { DraftWorkspace, type DraftWorkspaceHandle } from "../draft-workspace";
import { RevisionHistory } from "../revision-history";
import { useDraft, type DraftState } from "../use-draft";
import type { AppearanceTab } from "./appearance-tab-keys";
import { AppearanceTabs } from "./appearance-tabs";
import { ArrangedHome, type ToolChoice } from "./arranged-home";
import { isArranged, LayoutFields, layoutLabel, supportedLayoutNames } from "./layout-fields";
import { MoveButtons } from "./move-buttons";
import { FooterFields, NavigationFields } from "./navigation-fields";
import { PlacementFields, type Service } from "./placement-fields";
import { hasInvalidLinks, SectionFields, type Choices } from "./section-fields";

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

/** 草稿的版型欄位：只帶自己改過的鍵（圖片位置、版型、區塊）。 */
type LayoutEdits = Partial<Pick<Homepage, (typeof LAYOUT_DRAFT_KEYS)[number]>>;
type PublicLayout = Omit<LayoutEdits, "layout"> & { layout?: string };

const NO_PUBLIC_LAYOUT: PublicLayout = {};

const pickLayoutEdits = (content: Homepage | undefined): LayoutEdits => Object.fromEntries(
  LAYOUT_DRAFT_KEYS.filter((key) => content?.[key] !== undefined).map((key) => [key, content![key]]),
);

/** 發布送出 `sent` 之後還沒公開的修改：發布期間又改過的鍵。 */
function unsentEdits(edits: LayoutEdits, sent: LayoutEdits): LayoutEdits {
  const next: Record<string, unknown> = { ...edits };
  if (edits.layout === sent.layout) delete next.layout;
  for (const field of KEYED_LAYOUT_FIELDS) {
    const before: Record<string, unknown> = sent[field] ?? {};
    const rest = Object.entries(edits[field] ?? {}).filter(([key, value]) => before[key] !== value);
    if (rest.length) next[field] = Object.fromEntries(rest);
    else delete next[field];
  }
  return next as LayoutEdits;
}

/**
 * 外觀與首頁的三個頁籤，共用一份草稿、自動儲存與發布；停止編輯後自動儲存，發布後才公開。
 */
export function HomepageEditor({
  initial, draft, publicRevision, canPublish, publicLayout = NO_PUBLIC_LAYOUT, initialTab = "home", services = [], unpublishedServices = [], tools = [],
  missingImages = [], classic, newsletterClosed = false, ...choices
}: Omit<Choices, "casesClosed"> & {
  initial: Homepage;
  draft: DraftState<Homepage>;
  publicRevision: number;
  canPublish: boolean;
  /** 公開中的版型、編排、區塊補充內容與版面圖片。 */
  publicLayout?: PublicLayout;
  initialTab?: AppearanceTab;
  /** 公開且上架的服務。 */
  services?: Service[];
  /** 只在服務項目草稿裡、尚未公開的服務名稱。 */
  unpublishedServices?: string[];
  /** 未刪除的工具；首頁只能挑選已上架的。 */
  tools?: ToolChoice[];
  /** 草稿引用但媒體庫已沒有的版面圖片網址。 */
  missingImages?: string[];
  /** 經典版專用文案；放在首頁頁籤。 */
  classic?: ReactNode;
  /** 電子報的總開關是否關閉。 */
  newsletterClosed?: boolean;
}) {
  const [sections, setSections] = useState(() => fillAddedFields(draft?.content ?? initial).sections);
  const [navItems, setNavItems] = useState(() => fillAddedFields(draft?.content ?? initial).navItems);
  const [switches, setSwitches] = useState(() => publicPageSwitches(draft?.content ?? initial));
  const [edits, setEdits] = useState<LayoutEdits>(() => omitUnchangedLayoutKeys(pickLayoutEdits(draft?.content), publicLayout));
  // 剛發布的內容在重新整理帶回新的公開值之前先疊在畫面上
  const [sent, setSent] = useState<{ over: PublicLayout; values: LayoutEdits }>();
  const published = sent?.over === publicLayout ? mergeLayoutContent(publicLayout, sent.values) : publicLayout;
  const router = useRouter();
  /** 得知公開內容可能已被他人更新時的公開值；重新整理帶回新物件前，不拿它判斷「相同」。 */
  const [outdated, setOutdated] = useState<PublicLayout>();
  const [tab, setTab] = useState<AppearanceTab>(initialTab);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<HomeSectionKey[]>([]);
  const form = useRef<HTMLDivElement>(null);
  const workspace = useRef<DraftWorkspaceHandle>(null);
  const preview = useRef<DraftPreviewHandle>(null);
  // 略過全空的連結列與沒有圖片的專用封面，保留管理者刻意清空的文案
  const content = {
    sections: sections.map((section) => ({
      ...section,
      links: section.links.filter((link) => link.label.trim() || link.href.trim()),
      coverOverrides: section.coverOverrides.filter((cover) => cover.image),
    })),
    navItems,
    ...switches,
    ...edits,
  };
  // initial（目前公開的內容）由伺服器端產生
  const state = useDraft({
    url: "/api/page-drafts/homepage", content, draft, publicRevision,
    onPublicChanged: (done) => {
      if (done) {
        // 版型欄位已是公開值，不再帶在草稿裡；發布期間又改過的留著
        setSent((before) => ({
          over: publicLayout,
          values: mergeLayoutContent(before?.over === publicLayout ? before.values : {}, edits),
        }));
        setEdits((latest) => unsentEdits(latest, edits));
        state.forget(LAYOUT_DRAFT_KEYS.filter((key) => edits[key] !== undefined));
      } else setOutdated(publicLayout);
      router.refresh();
    },
  });

  // 和公開內容不同的項目；發布只會改變這些
  const changes = describeDraftChanges(content as Homepage, { ...initial, ...published } as Homepage, services);
  // 428 帶回的公開版本號比畫面上的新：清單要等重新整理讀到新內容才算得準
  const publicStale = state.overwrite !== null && publicRevision < state.overwrite.publicRevision;
  // 取代他人草稿後，對方可能也發布過，公開值要重新讀
  const toolbarDraft = {
    ...state,
    replaceWithMine: async () => {
      setOutdated(publicLayout);
      await state.replaceWithMine();
      router.refresh();
    },
  };
  const overwriteDetail = `公開內容在你編輯期間更新過。${changes.length
    ? `按「仍要發布」後，下列項目會改成你的版本：${changes.join("、")}。其他項目保留目前公開的內容。`
    : "你的草稿和目前公開的內容相同，發布不會改變公開內容。"}`;
  const current = mergeLayoutContent(published, edits);
  const publicLayoutKey = published.layout ?? HOMEPAGE_LAYOUTS[0];
  const layout: string = current.layout ?? publicLayoutKey;
  const arranged = isArranged(layout) ? layout : null;
  const arrangement = arranged ? current.arrangements?.[arranged] ?? defaultArrangement(arranged) : undefined;
  const extras = current.sectionExtras ?? {};
  const placements = current.placements ?? {};

  // 草稿改選版型時預覽跟著換；沒改選而公開版型不用共用首頁時，改用有用到的版型
  const usesShared = isSiteLayout(publicLayoutKey) && SITE_LAYOUT_REGISTRY[publicLayoutKey].usesHomepage;
  const first = edits.layout ?? (usesShared && isSiteLayout(publicLayoutKey) ? publicLayoutKey : HOMEPAGE_LAYOUTS[0]);
  const previewLayouts = [...new Set([isSiteLayout(first) ? first : HOMEPAGE_LAYOUTS[0], ...HOMEPAGE_LAYOUTS])]
    .map((key) => ({ key, label: SITE_LAYOUT_REGISTRY[key].label }));
  // 內頁預覽用草稿選用的版型，沒改就用公開中的（經典版也一樣）
  const inner = edits.layout ?? publicLayoutKey;
  const viewLayout = isSiteLayout(inner) ? { key: inner, label: SITE_LAYOUT_REGISTRY[inner].label } : undefined;

  // 有自己編排的版型看不到的區塊，缺標題、連結或篇數有錯時仍會擋住發布，因此要列出來
  const hiddenInvalid = arranged ? sections.filter((section) => (section.key === "topics" || section.key === "latest")
    && !revealed.includes(section.key)
    && ((requiresTitle(section) && !section.title.trim()) || hasInvalidLinks(section)
      || (HOME_SECTION_FIELDS[section.key].count && (section.count < 1 || section.count > 12)))).map(({ key }) => key) : [];
  if (hiddenInvalid.length) setRevealed((value) => [...value, ...hiddenInvalid]);

  const layoutChange = layout !== publicLayoutKey && edits.layout !== undefined
    ? `版型將由「${layoutLabel(publicLayoutKey)}」改為「${layoutLabel(layout)}」。` : "";
  const pageChanges = describePageChanges(publicPageSwitches(initial), switches);
  // 需要確認時列出全部變更；覆寫確認的說明已列過，不重複
  const publishWarning = [pageChanges, layoutChange].filter(Boolean);
  if (publishWarning.length && changes.length && !state.overwrite) publishWarning.push(`本次發布的全部變更：${changes.join("、")}`);

  function selectTab(next: AppearanceTab) {
    setTab(next);
    window.history.replaceState(null, "", `?tab=${next}`);
  }

  /** 依固定識別碼更新，避免排序後寫入錯誤項目。 */
  const updateSection = (key: HomeSectionKey, patch: Partial<HomeSection>) => (
    setSections((previous) => previous.map((item) => item.key === key ? { ...item, ...patch } : item))
  );
  /** 版型欄位的修改都經過這裡：改回公開值的鍵不留在草稿。 */
  const editLayout = (change: (value: LayoutEdits) => LayoutEdits) => (
    setEdits((value) => omitUnchangedLayoutKeys(change(value), published))
  );
  const editArrangement = (next: typeof arrangement) => (
    editLayout((value) => ({ ...value, arrangements: { ...value.arrangements, [arranged!]: next } }))
  );
  const editExtras = (patch: NonNullable<LayoutEdits["sectionExtras"]>) => (
    editLayout((value) => ({ ...value, sectionExtras: { ...value.sectionExtras, ...patch } }))
  );
  const editCta = (patch: { title?: string; description?: string }) => (
    editExtras({ cta: { eyebrow: "", title: "", description: "", links: [], ...extras.cta, ...patch } })
  );

  /** 一次只展開一個區塊；上方的區塊收合時版面會位移，讓點選的區塊留在畫面內。 */
  function toggle(key: string, section: HTMLElement | null) {
    flushSync(() => setOpenKey(openKey === key ? null : key));
    section?.scrollIntoView({ block: "nearest" });
  }

  /** 點選預覽畫面：切回編輯區並移到對應的欄位；首頁區塊同時展開。 */
  function editFromPreview(target: PreviewTarget) {
    workspace.current?.showEdit();
    const chrome = target === "header" ? "#navigation-switches" : target === "footer" ? "#footer-switches" : null;
    flushSync(() => {
      selectTab("home");
      if (!chrome) setOpenKey(target);
    });
    const area = form.current?.querySelector<HTMLElement>(chrome ?? `[data-section="${target}"]`);
    area?.scrollIntoView({ block: "start" });
    (chrome ? area : area?.querySelector<HTMLElement>("[aria-expanded]"))?.focus({ preventScroll: true });
  }

  /** 找出第一個未填好的欄位，切到它的頁籤、展開所在區塊並移過去。 */
  function validate() {
    // 只查草稿欄位；經典版文案有自己的儲存
    const field = form.current?.querySelector<HTMLInputElement>("[data-shared] :is(input, textarea, select):invalid");
    if (!field) return true;
    const key = field.closest<HTMLElement>("[data-section]")?.dataset.section;
    flushSync(() => {
      selectTab(field.closest<HTMLElement>("[data-tab]")!.dataset.tab as AppearanceTab);
      if (key) setOpenKey(key);
    });
    field.checkValidity();
    field.focus();
    field.reportValidity();
    return false;
  }

  function locate(view: PreviewView, placement: string) {
    workspace.current?.showPreview();
    preview.current?.locate(view, placement);
  }

  const panel = (key: AppearanceTab, children: ReactNode) => (
    <div role="tabpanel" id={`panel-${key}`} aria-labelledby={`tab-${key}`} data-tab={key} hidden={tab !== key}>
      <div className="space-y-4">{children}</div>
    </div>
  );
  // 欄位樣式排除對話框：圖片欄位的媒體選擇器與裁切視窗也在 fieldset 之內
  const fields = (children: ReactNode) => (
    <fieldset key="shared" data-shared disabled={!state.hydrated} className="min-w-0 text-sm [&_label:not(dialog_*)]:block [&_input:not([type=checkbox]):not([type=radio]):not([type=file]):not(dialog_*)]:block [&_input:not([type=checkbox]):not([type=radio]):not(dialog_*)]:w-full [&_input:not(dialog_*)]:rounded-lg [&_input:not(dialog_*)]:border [&_input:not(dialog_*)]:border-control [&_input:not(dialog_*)]:p-2 [&_textarea:not(dialog_*)]:block [&_textarea:not(dialog_*)]:w-full [&_textarea:not(dialog_*)]:rounded-lg [&_textarea:not(dialog_*)]:border [&_textarea:not(dialog_*)]:border-control [&_textarea:not(dialog_*)]:p-2">
      <div className="space-y-4">{children}</div>
    </fieldset>
  );

  const sharedSections = (list: HomeSection[]) => list.map((section) => {
    const name = HOME_SECTION_LABELS[section.key];
    const index = sections.indexOf(section);
    const update = (patch: Partial<HomeSection>) => updateSection(section.key, patch);
    return (
      <section key={section.key} data-section={section.key} aria-label={name} className="scroll-mt-20 space-y-4 admin-card p-5">
        <div className="flex flex-wrap items-center gap-4">
          <h3 className="mr-auto text-lg font-semibold">{name}</h3>
          {!arranged && <>
            <label><input type="checkbox" aria-label={"顯示" + name} checked={section.enabled}
              onChange={(e) => update({ enabled: e.target.checked })} /> 顯示</label>
            <MoveButtons name={name} items={sections} index={index} onChange={setSections} />
          </>}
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
  });

  // 目前版型用到的內容排在前面；以 key 保留切換版型時兩邊尚未儲存的輸入
  const classicFirst = !(isSiteLayout(publicLayoutKey) && SITE_LAYOUT_REGISTRY[publicLayoutKey].usesHomepage);
  const classicBlock = classic ? <div key="classic">{classic}</div> : null;

  return (
    // 可點範圍至少 44px、輸入框文字至少 16px；媒體選擇器等對話框沿用自己的樣式
    <div className="space-y-4 text-primary [&_:is(button,select):not(dialog_*)]:min-h-11 [&_button:not(dialog_*)]:min-w-11 [&_:is(input,textarea,select):not(dialog_*)]:text-base [&_input:not([type=checkbox]):not([type=radio]):not(dialog_*)]:min-h-11 [&_label:has(>input[type=checkbox]):not(dialog_*)]:!flex [&_label:has(>input[type=radio]):not(dialog_*)]:!flex [&_label:has(>input[type=checkbox]):not(dialog_*)]:min-h-11 [&_label:has(>input[type=radio]):not(dialog_*)]:min-h-11 [&_label:has(>input[type=checkbox]):not(dialog_*)]:items-center [&_label:has(>input[type=radio]):not(dialog_*)]:items-center [&_label:has(>input[type=checkbox]):not(dialog_*)]:gap-2 [&_label:has(>input[type=radio]):not(dialog_*)]:gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">首頁與版面</h2>
        <RevisionHistory resource="homepage" name="首頁設定" unsaved={state.dirty} draft={{ revision: state.revision }}
          onReload={state.unsaved.reloadDiscardingChanges} />
      </div>
      <p>三個頁籤是同一份草稿：編輯會自動儲存，按「發布」後訪客才看得到。</p>
      <AppearanceTabs current={tab} onSelect={selectTab} />
      <DraftToolbar draft={toolbarDraft} canPublish={canPublish} validate={validate}
        unchanged={changes.length === 0 && state.conflict === null && outdated !== publicLayout}
        overwriteDetail={overwriteDetail} reloadPublic={publicStale ? () => router.refresh() : undefined}
        publishWarning={publishWarning.join("\n")}
        publishWarningTitle={pageChanges ? undefined : "發布會改變版型"} />
      <DraftWorkspace ref={workspace}
        preview={<DraftPreview ref={preview} page="homepage" version={state.version} stale={state.dirty || state.busy === "save"}
          layouts={previewLayouts} viewLayout={viewLayout} views onSelect={editFromPreview}
          homeNote={!usesShared && edits.layout === undefined && isSiteLayout(publicLayoutKey)
            ? `${SITE_LAYOUT_REGISTRY[publicLayoutKey].label}版不使用這些首頁設定，所以首頁以其他版型預覽。` : undefined} />}>
        <div ref={form}>
          {panel("home", <>
            {classicFirst && classicBlock}
            {fields(<>
              <h2 className="text-xl font-semibold">首頁區塊</h2>
              <p>只影響使用共用首頁設定的版型。按「編輯」或點預覽畫面，就會展開區塊的欄位。</p>
              {arranged ? <>
                <ArrangedHome {...choices} casesClosed={!switches.showCases} layout={arranged} arrangement={arrangement!}
                  onArrangement={editArrangement} sections={sections} updateSection={updateSection} extras={extras} onExtras={editExtras}
                  services={services} tools={tools} openKey={openKey} toggle={toggle} />
                {sharedSections(sections.filter(({ key }) => revealed.includes(key)))}
              </> : sharedSections(sections)}
              <NavigationFields navItems={navItems} onChange={setNavItems} switches={switches} onSwitch={setSwitches} />
              <FooterFields newsletterClosed={newsletterClosed} switches={switches} onSwitch={setSwitches} />
              {arranged && (
                <div className="space-y-3 rounded-lg border border-line bg-surface p-4">
                  <label>合作區塊標題<input maxLength={80} value={extras.cta?.title ?? ""} onChange={(e) => editCta({ title: e.target.value })} /></label>
                  <label>合作區塊說明<textarea rows={3} maxLength={400} value={extras.cta?.description ?? ""}
                    onChange={(e) => editCta({ description: e.target.value })} /></label>
                </div>
              )}
            </>)}
            {!classicFirst && classicBlock}
          </>)}
          {panel("images", fields(
            <PlacementFields placements={placements} services={services} unpublishedServices={unpublishedServices}
              missingImages={missingImages} layoutName={layoutLabel(layout)} supported={arranged !== null}
              supportedNames={supportedLayoutNames()} onLocate={locate}
              onChange={(key, placement) => editLayout((value) => ({
                ...value, placements: { ...value.placements, [key]: placement },
              }))} />,
          ))}
          {panel("layout", fields(
            <LayoutFields selected={layout} published={publicLayoutKey} arrangement={arrangement} canPreviewSite={canPublish}
              onSelect={(next) => editLayout((value) => ({ ...value, layout: next as LayoutEdits["layout"] }))}
              onPalette={(palette) => editArrangement({ ...arrangement!, palette })} />,
          ))}
        </div>
      </DraftWorkspace>
    </div>
  );
}
