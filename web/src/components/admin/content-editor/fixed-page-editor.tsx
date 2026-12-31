"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { requestErrorMessage } from "@/lib/api-client";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";
import type { DraftPage } from "@/modules/page-drafts/client";
import type { SitePageRecord } from "@/modules/site-pages";
import { ABOUT_SEO_LIMITS } from "@/modules/site-settings/client";
import { AdminDialog } from "../admin-dialog";
import { AdminFeedback } from "../admin-feedback";
import { DraftPreview } from "../draft-preview";
import { DraftToolbar } from "../draft-toolbar";
import { ContentEditorField } from "../post-form/content-editor-field";
import { Field } from "../post-form/field";
import { RevisionHistory } from "../revision-history";
import { useAuthoringContent } from "../use-authoring-content";
import { useDraft, type DraftState } from "../use-draft";
import { useStripSaveConfirmation } from "../use-strip-save-confirmation";
import { useUnsavedChanges } from "../use-unsaved-changes";
import { ContentEditorFrame } from "./content-editor-frame";
import { CONTENT_FIELDS, type FixedPage } from "./fields";
import { PageSearchFields } from "./page-search-fields";

const LIST_PATH = "/admin/pages";

/** 畫面上的輸入；頁面沒有的欄位固定為 false，不顯示也不儲存。 */
type PageValues = {
  title: string;
  content: string;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
  seoTitle: string;
  seoDescription: string;
  hideTitle: boolean;
  published: boolean;
};

/** 各頁儲存格式與共用欄位的對應。 */
type PageConfig<Stored, Page extends FixedPage = FixedPage> = {
  page: Page;
  heading: string;
  titleLimit?: number;
  seoLimits?: { seoTitle: number; seoDescription: number };
  seoDescriptionPlaceholder?: string;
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
};

const ABOUT: PageConfig<AboutContent, "about"> = {
  page: "about",
  heading: "關於我",
  titleLimit: 200,
  seoLimits: { seoTitle: ABOUT_SEO_LIMITS.aboutSeoTitle, seoDescription: ABOUT_SEO_LIMITS.aboutSeoDescription },
  seoDescriptionPlaceholder: "留空時使用站點描述",
  read: (stored) => ({
    title: stored.aboutTitle ?? "",
    content: stored.aboutContent ?? "",
    allowRawHtml: stored.aboutAllowRawHtml,
    showRawHtmlToc: stored.aboutShowRawHtmlToc,
    seoTitle: stored.aboutSeoTitle ?? "",
    seoDescription: stored.aboutSeoDescription ?? "",
    hideTitle: stored.aboutHideTitle,
    published: false,
  }),
  write: (values) => ({
    aboutTitle: values.title.trim() || null,
    aboutContent: values.content,
    aboutAllowRawHtml: values.allowRawHtml,
    aboutShowRawHtmlToc: values.showRawHtmlToc,
    aboutSeoTitle: values.seoTitle.trim() || null,
    aboutSeoDescription: values.seoDescription.trim() || null,
    aboutHideTitle: values.hideTitle,
  }),
};

const COLLABORATION: PageConfig<SitePageRecord, "collaboration"> = {
  page: "collaboration",
  heading: "合作邀約",
  read: (stored) => ({
    ...stored,
    title: stored.title ?? "",
    content: stored.content ?? "",
    seoTitle: stored.seoTitle ?? "",
    seoDescription: stored.seoDescription ?? "",
    hideTitle: false,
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
    /** 回到指定的內容；重新掛載編輯器，避免保留舊的輸入。 */
    reset(values: PageValues) {
      setFields(values);
      editor.reset(values.content, values.allowRawHtml ? "raw" : "visual");
    },
  };
}
type PageForm = ReturnType<typeof usePageForm>;

function PageMain<Stored>({ config, form }: { config: PageConfig<Stored>; form: PageForm }) {
  const { values, editor, update } = form;
  const titleId = `${config.page}-title`;
  return (
    <fieldset disabled={!form.hydrated} className="min-w-0 space-y-6">
      <Field label="標題" htmlFor={titleId}>
        <input id={titleId} className="w-full admin-input" value={values.title} maxLength={config.titleLimit}
          onChange={(event) => update({ title: event.target.value })} placeholder={config.heading} />
      </Field>
      <ContentEditorField
        key={editor.editorVersion}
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

function PageSettings<Stored>({ config, form }: { config: PageConfig<Stored>; form: PageForm }) {
  const { values, update } = form;
  const fields = CONTENT_FIELDS[config.page];
  const hintId = `${config.page}-hide-title-hint`;
  return (
    <fieldset disabled={!form.hydrated} className="min-w-0 space-y-6">
      {fields.visibility && (
        <label className="flex min-h-11 items-center gap-3 text-sm text-primary">
          <input type="checkbox" checked={values.published} onChange={(event) => update({ published: event.target.checked })} />
          發布此頁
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
      <PageSearchFields idPrefix={config.page} value={values} limits={config.seoLimits}
        descriptionPlaceholder={config.seoDescriptionPlaceholder} onChange={update} />
    </fieldset>
  );
}

type DraftEditorProps<Stored> = {
  initial: Stored;
  draft: DraftState<Stored>;
  publicRevision: number;
  canPublish: boolean;
};

/** 固定頁面的草稿；停止編輯後自動儲存，發布後才公開。 */
function FixedPageEditor<Stored extends object>({ config, initial, draft, publicRevision, canPublish }: DraftEditorProps<Stored> & {
  config: PageConfig<Stored, FixedPage & DraftPage>;
}) {
  const { page, heading } = config;
  // 較早儲存的草稿可能沒有新欄位，以目前公開的值補上
  const form = usePageForm(config.read({ ...initial, ...draft?.content }));
  const state = useDraft({ url: `/api/page-drafts/${page}`, content: config.write(form.values), draft, publicRevision });
  const [previewing, setPreviewing] = useState(false);
  const save = () => { if (state.dirty) void state.save(); };

  return (
    <ContentEditorFrame
      testId={`${page}-editor-form`}
      bar={{
        title: heading,
        listPath: LIST_PATH,
        showPreviewButton: true,
        // 儲存完成後預覽會自行更新
        onPreviewClick() {
          save();
          setPreviewing(true);
        },
        extra: <RevisionHistory resource={page} name={heading} size="sm" unsaved={state.dirty} draft={{ revision: state.revision }}
          onReload={state.unsaved.reloadDiscardingChanges} />,
        message: null,
        saving: state.busy !== null,
        onSubmit: save,
      }}
      status={
        <>
          <p className="text-sm text-base-300">編輯會自動儲存為草稿，按「發布」後訪客才看得到。</p>
          <DraftToolbar draft={state} canPublish={canPublish} />
        </>
      }
      main={<PageMain config={config} form={form} />}
      settings={<PageSettings config={config} form={form} />}
    >
      <AdminDialog open={previewing} size="large" title={`預覽：${heading}`} onClose={() => setPreviewing(false)}
        actions={<Button type="button" size="sm" variant="ghost" onClick={() => setPreviewing(false)}>關閉</Button>}>
        <div className="space-y-3 overflow-y-auto p-4">
          {state.failure || state.conflict
            ? <AdminFeedback tone="error" message="最近的修改尚未儲存，預覽顯示上次儲存的內容。關閉預覽可查看原因。" />
            : null}
          <DraftPreview page={page} version={state.version} />
        </div>
      </AdminDialog>
    </ContentEditorFrame>
  );
}

export function AboutEditor(props: DraftEditorProps<AboutContent>) {
  return <FixedPageEditor config={ABOUT} {...props} />;
}

/** 合作邀約仍是儲存即生效。 */
export function CollaborationEditor({ initial }: { initial: SitePageRecord }) {
  const { page, heading } = COLLABORATION;
  const form = usePageForm(COLLABORATION.read(initial));
  const { values } = form;
  const router = useRouter();
  const [saved, setSaved] = useState(values);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stripConfirmation = useStripSaveConfirmation();
  const changed = JSON.stringify(values) !== JSON.stringify(saved);
  const unsaved = useUnsavedChanges(changed);

  function clearFeedback() {
    setMessage(null);
    setError(null);
  }

  async function save() {
    clearFeedback();
    if (form.stripped && !(await stripConfirmation.ask())) return;
    setSaving(true);
    try {
      const response = await fetch("/api/site-pages/collaboration", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(COLLABORATION.write(values)),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json?.message || "儲存失敗");
      setSaved(values);
      setMessage("已儲存");
      router.refresh();
    } catch (cause) {
      setError(requestErrorMessage(cause, "儲存失敗"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ContentEditorFrame
      testId={`${page}-editor-form`}
      bar={{
        title: heading,
        listPath: LIST_PATH,
        showPreviewButton: false,
        extra: <>
          <RevisionHistory resource={page} name={heading} size="sm" unsaved={changed} onReload={unsaved.reloadDiscardingChanges} />
          {changed ? (
            <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => unsaved.requestDiscard(() => {
              form.reset(saved);
              clearFeedback();
            })}>取消變更</Button>
          ) : null}
        </>,
        message,
        error,
        saving,
        onSubmit: save,
      }}
      main={<PageMain config={COLLABORATION} form={form} />}
      settings={<PageSettings config={COLLABORATION} form={form} />}
    >
      {stripConfirmation.dialog}
      {unsaved.dialog}
    </ContentEditorFrame>
  );
}
