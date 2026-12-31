"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";
import type { DraftPage } from "@/modules/page-drafts/client";
import type { SitePageRecord } from "@/modules/site-pages";
import { ABOUT_INTRO_LIMITS, ABOUT_SEO_LIMITS } from "@/modules/site-settings/client";
import { AdminDialog } from "../admin-dialog";
import { AdminFeedback } from "../admin-feedback";
import { DraftPreview } from "../draft-preview";
import { DraftToolbar } from "../draft-toolbar";
import { ContentEditorField } from "../post-form/content-editor-field";
import { Field } from "../post-form/field";
import { RevisionHistory } from "../revision-history";
import { useAuthoringContent } from "../use-authoring-content";
import { useDraft, type DraftState } from "../use-draft";
import { STRIPPED_WARNING, useStripSaveConfirmation } from "../use-strip-save-confirmation";
import { ContentEditorFrame } from "./content-editor-frame";
import { CONTENT_FIELDS, type FixedPage } from "./fields";
import { PageSearchFields } from "./page-search-fields";
import { PortraitFields } from "./portrait-fields";

const LIST_PATH = "/admin/pages";

/** 畫面上的輸入；頁面沒有的欄位固定為空白或 false，不顯示也不儲存。 */
type PageValues = {
  title: string;
  content: string;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
  seoTitle: string;
  seoDescription: string;
  hideTitle: boolean;
  published: boolean;
  excerpt: string;
  portrait: string;
  portraitAlt: string;
};

/** 各頁儲存格式與共用欄位的對應。 */
type PageConfig<Stored> = {
  page: FixedPage & DraftPage;
  heading: string;
  titleLimit?: number;
  seoLimits?: { seoTitle: number; seoDescription: number };
  seoDescriptionPlaceholder?: string;
  /** 前台啟用狀態改變時，發布前說明的影響。 */
  visibilityEffects?: { opened: string; closed: string };
  read: (stored: Stored) => PageValues;
  write: (values: PageValues) => Stored;
};

export type AboutContent = {
  aboutTitle: string | null;
  aboutContent: string | null;
  aboutAllowRawHtml: boolean;
  aboutShowRawHtmlToc: boolean;
  aboutSeoTitle: string | null;
  aboutSeoDescription: string | null;
  aboutHideTitle: boolean;
  aboutExcerpt: string | null;
  aboutPortrait: string | null;
  aboutPortraitAlt: string | null;
};

const ABOUT: PageConfig<AboutContent> = {
  page: "about",
  heading: "關於我",
  titleLimit: 200,
  seoLimits: { seoTitle: ABOUT_SEO_LIMITS.aboutSeoTitle, seoDescription: ABOUT_SEO_LIMITS.aboutSeoDescription },
  seoDescriptionPlaceholder: "留空時使用摘要，再來是站點描述",
  read: (stored) => ({
    title: stored.aboutTitle ?? "",
    content: stored.aboutContent ?? "",
    allowRawHtml: stored.aboutAllowRawHtml,
    showRawHtmlToc: stored.aboutShowRawHtmlToc,
    seoTitle: stored.aboutSeoTitle ?? "",
    seoDescription: stored.aboutSeoDescription ?? "",
    hideTitle: stored.aboutHideTitle,
    published: false,
    excerpt: stored.aboutExcerpt ?? "",
    portrait: stored.aboutPortrait ?? "",
    portraitAlt: stored.aboutPortraitAlt ?? "",
  }),
  write: (values) => ({
    aboutTitle: values.title.trim() || null,
    aboutContent: values.content,
    aboutAllowRawHtml: values.allowRawHtml,
    aboutShowRawHtmlToc: values.showRawHtmlToc,
    aboutSeoTitle: values.seoTitle.trim() || null,
    aboutSeoDescription: values.seoDescription.trim() || null,
    aboutHideTitle: values.hideTitle,
    aboutExcerpt: values.excerpt.trim() || null,
    aboutPortrait: values.portrait || null,
    aboutPortraitAlt: values.portraitAlt.trim() || null,
  }),
};

const COLLABORATION: PageConfig<SitePageRecord> = {
  page: "collaboration",
  heading: "合作邀約",
  visibilityEffects: {
    opened: "前台啟用狀態：合作邀約（/collaboration）會公開。",
    closed: "前台啟用狀態：合作邀約（/collaboration）會下架，訪客看不到內容。合作聯絡頁已發布時，這個網址會轉到 /contact；未發布時回應 404。",
  },
  seoDescriptionPlaceholder: "留空時不提供說明，由搜尋引擎自行擷取內容",
  read: (stored) => ({
    ...stored,
    title: stored.title ?? "",
    content: stored.content ?? "",
    seoTitle: stored.seoTitle ?? "",
    seoDescription: stored.seoDescription ?? "",
    hideTitle: false,
    excerpt: "",
    portrait: "",
    portraitAlt: "",
  }),
  write: (values) => ({
    title: values.title.trim() || null,
    content: values.content,
    allowRawHtml: values.allowRawHtml,
    showRawHtmlToc: values.showRawHtmlToc,
    seoTitle: values.seoTitle.trim() || null,
    seoDescription: values.seoDescription.trim() || null,
    published: values.published,
  }),
};

const SEARCH_FIELDS = [["seoTitle", "SEO 標題"], ["seoDescription", "SEO 說明"]] as const;
const quoted = (value: string) => (value ? `「${value}」` : "（留空）");

/** 發布會改變的前台啟用狀態與搜尋文字，每項一行；都沒變時為空字串。 */
function describePublish(before: PageValues, after: PageValues, effects: PageConfig<unknown>["visibilityEffects"]) {
  const visibility = effects && before.published !== after.published ? [after.published ? effects.opened : effects.closed] : [];
  const search = SEARCH_FIELDS.flatMap(([key, label]) => {
    const [from, to] = [before[key].trim(), after[key].trim()];
    return from === to ? [] : [`${label}：${quoted(from)}改為${quoted(to)}`];
  });
  return [...visibility, ...search].join("\n");
}

function usePageForm(initial: PageValues) {
  const hydrated = useHydrated();
  const [fields, setFields] = useState(initial);
  const editor = useAuthoringContent(initial.content, initial.allowRawHtml);
  const { content, allowRawHtml } = editor;
  const stripped = useMemo(() => !allowRawHtml && detectStrippedRichHtml(content), [allowRawHtml, content]);
  return {
    hydrated,
    editor,
    /** 一般模式的內容含會被剝除的格式。 */
    stripped,
    values: { ...fields, content, allowRawHtml },
    update: (patch: Partial<PageValues>) => setFields((previous) => ({ ...previous, ...patch })),
  };
}
type PageForm = ReturnType<typeof usePageForm>;

function PageMain<Stored>({ config, form }: { config: PageConfig<Stored>; form: PageForm }) {
  const { values, editor, update } = form;
  const titleId = `${config.page}-title`;
  const excerptId = `${config.page}-excerpt`;
  return (
    <fieldset disabled={!form.hydrated} className="min-w-0 space-y-6">
      <Field label="標題" htmlFor={titleId}>
        <input id={titleId} className="w-full admin-input" value={values.title} maxLength={config.titleLimit}
          onChange={(event) => update({ title: event.target.value })} placeholder={config.heading} />
      </Field>
      {CONTENT_FIELDS[config.page].intro && (
        <Field label="摘要" htmlFor={excerptId}>
          <textarea id={excerptId} className="w-full admin-input" rows={3} value={values.excerpt} maxLength={ABOUT_INTRO_LIMITS.aboutExcerpt}
            onChange={(event) => update({ excerpt: event.target.value })} placeholder="顯示在內容上方，留空時不顯示" />
        </Field>
      )}
      <ContentEditorField
        authoringMode={editor.authoringMode}
        onModeChange={editor.switchMode}
        pendingSwitchTarget={editor.pendingSwitchTarget}
        onConfirmPendingSwitch={editor.confirmPendingSwitch}
        onCancelPendingSwitch={editor.cancelPendingSwitch}
        content={values.content}
        onContentChange={editor.setContent}
        allowRawHtml={values.allowRawHtml}
        showRawHtmlToc={values.showRawHtmlToc}
        onShowRawHtmlTocChange={(showRawHtmlToc) => update({ showRawHtmlToc })}
        showRichHtmlWarning={form.stripped}
      />
    </fieldset>
  );
}

const portraitAltId = (page: FixedPage) => `${page}-portrait-alt`;

function PageSettings<Stored>({ config, form, altMissing }: { config: PageConfig<Stored>; form: PageForm; altMissing: boolean }) {
  const { values, update } = form;
  const fields = CONTENT_FIELDS[config.page];
  const hintId = `${config.page}-hide-title-hint`;
  return (
    <fieldset disabled={!form.hydrated} className="min-w-0 space-y-6">
      {fields.visibility && (
        <label className="flex min-h-11 items-center gap-3 text-sm text-primary">
          <input type="checkbox" checked={values.published} onChange={(event) => update({ published: event.target.checked })} />
          前台啟用此頁
        </label>
      )}
      {fields.hideTitle && (
        <div>
          <label className="flex min-h-11 items-center gap-3 text-sm text-primary">
            <input type="checkbox" checked={values.hideTitle} aria-describedby={hintId}
              onChange={(event) => update({ hideTitle: event.target.checked })} />
            隱藏頁面標題區
          </label>
          <p id={hintId} className="text-sm text-base-300">畫面從內容開始；標題仍提供給搜尋引擎與螢幕閱讀器。</p>
        </div>
      )}
      {fields.intro && <PortraitFields altId={portraitAltId(config.page)} value={values} altMissing={altMissing} onChange={update} />}
      <PageSearchFields idPrefix={config.page} value={values} limits={config.seoLimits}
        descriptionPlaceholder={config.seoDescriptionPlaceholder} onChange={update} />
    </fieldset>
  );
}

type DraftEditorProps<Stored> = {
  /** 目前公開的內容。 */
  initial: Stored;
  draft: DraftState<Stored>;
  publicRevision: number;
  canPublish: boolean;
};

/** 固定頁面的草稿；停止編輯後自動儲存，發布後才公開。 */
function FixedPageEditor<Stored extends object>({ config, initial, draft, publicRevision, canPublish }: DraftEditorProps<Stored> & {
  config: PageConfig<Stored>;
}) {
  const { page, heading } = config;
  const router = useRouter();
  // 較早儲存的草稿可能沒有新欄位，以目前公開的值補上
  const form = usePageForm(config.read({ ...initial, ...draft?.content }));
  const { values } = form;
  const state = useDraft({
    url: `/api/page-drafts/${page}`, content: config.write(values), draft, publicRevision,
    paused: form.stripped ? STRIPPED_WARNING : null,
    // initial 由伺服器端產生，發布後重新讀取才能比對下一次的變更
    onPublicChanged: () => router.refresh(),
  });
  const [previewing, setPreviewing] = useState(false);
  const [publishAttempted, setPublishAttempted] = useState(false);
  const altMissing = Boolean(values.portrait) && !values.portraitAlt.trim();
  const strip = useStripSaveConfirmation();
  /** 會剝除格式時先確認；取消時不執行，輸入保留。 */
  async function confirmed<T>(send: () => Promise<T>): Promise<T | undefined> {
    return form.stripped && !(await strip.ask()) ? undefined : send();
  }
  const guarded = {
    ...state,
    save: () => confirmed(state.save),
    replaceWithMine: () => confirmed(state.replaceWithMine),
    publish: (confirm?: number) => confirmed(() => state.publish(confirm)),
  };

  function validate() {
    setPublishAttempted(altMissing);
    if (altMissing) document.getElementById(portraitAltId(page))?.focus();
    return !altMissing;
  }

  return (
    <ContentEditorFrame
      testId={`${page}-editor-form`}
      bar={{
        title: heading,
        listPath: LIST_PATH,
        showPreviewButton: true,
        // 儲存完成後預覽會自行更新
        onPreviewClick() {
          if (!state.dirty) return setPreviewing(true);
          void confirmed(() => {
            setPreviewing(true);
            return state.save();
          });
        },
        extra: <RevisionHistory resource={page} name={heading} size="sm" unsaved={state.dirty} draft={{ revision: state.revision }}
          onReload={state.unsaved.reloadDiscardingChanges} />,
        message: null,
        saving: state.busy !== null,
        onSubmit: () => { if (state.dirty) void guarded.save(); },
      }}
      status={
        <>
          <p className="text-sm text-base-300">編輯會自動儲存為草稿，按「發布」後訪客才看得到。</p>
          <DraftToolbar draft={guarded} canPublish={canPublish} validate={validate} publishWarningTitle="確認發布的變更"
            publishWarning={describePublish(config.read(initial), values, config.visibilityEffects)} />
        </>
      }
      main={<PageMain config={config} form={form} />}
      settings={<PageSettings config={config} form={form} altMissing={publishAttempted && altMissing} />}
    >
      <AdminDialog open={previewing} size="large" title={`預覽：${heading}`} onClose={() => setPreviewing(false)}
        actions={<Button type="button" size="sm" variant="ghost" onClick={() => setPreviewing(false)}>關閉</Button>}>
        <div className="space-y-3 overflow-y-auto p-4">
          {(state.failure && !state.busy) || state.conflict
            ? <AdminFeedback tone="error" message="最近的修改尚未儲存，預覽顯示上次儲存的內容。關閉預覽可查看原因。" />
            : null}
          <DraftPreview page={page} version={state.version} />
        </div>
      </AdminDialog>
      {strip.dialog}
    </ContentEditorFrame>
  );
}

export function AboutEditor(props: DraftEditorProps<AboutContent>) {
  return <FixedPageEditor config={ABOUT} {...props} />;
}

export function CollaborationEditor(props: DraftEditorProps<SitePageRecord>) {
  return <FixedPageEditor config={COLLABORATION} {...props} />;
}
