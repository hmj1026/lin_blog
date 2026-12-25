"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { RevisionHistory } from "@/components/admin/revision-history";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { Field } from "@/components/admin/post-form/field";
import { ContentEditorField } from "@/components/admin/post-form/content-editor-field";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";
import type { SitePageRecord } from "@/modules/site-pages";
import { AboutSeoFields, type AboutSeo } from "./about-seo-fields";
import { DraftPreview } from "./draft-preview";
import { DraftToolbar } from "./draft-toolbar";
import { useAuthoringContent } from "./use-authoring-content";
import { useDraft, type DraftState } from "./use-draft";
import { useStripSaveConfirmation } from "./use-strip-save-confirmation";
import { requestErrorMessage } from "@/lib/api-client";

type AboutContent = {
  aboutTitle: string | null;
  aboutContent: string | null;
  aboutAllowRawHtml: boolean;
  aboutShowRawHtmlToc: boolean;
  aboutSeoTitle: string | null;
  aboutSeoDescription: string | null;
  aboutHideTitle: boolean;
};

const inputClass = "w-full admin-input";

/** 「關於我」的草稿；停止編輯後自動儲存，發布後才公開。 */
export function AboutEditorForm({ initial, draft, publicRevision, canPublish }: {
  initial: AboutContent;
  draft: DraftState<AboutContent>;
  publicRevision: number;
  canPublish: boolean;
}) {
  // 較早儲存的草稿沒有 SEO 欄位，以目前公開的值補上
  const start = { ...initial, ...draft?.content };
  const [title, setTitle] = useState(start.aboutTitle ?? "");
  const [seo, setSeo] = useState<AboutSeo>({
    seoTitle: start.aboutSeoTitle ?? "",
    seoDescription: start.aboutSeoDescription ?? "",
    hideTitle: start.aboutHideTitle,
  });
  const [showRawHtmlToc, setShowRawHtmlToc] = useState(start.aboutShowRawHtmlToc);
  const editor = useAuthoringContent(start.aboutContent ?? "", start.aboutAllowRawHtml);
  const state = useDraft({
    page: "about",
    content: {
      aboutTitle: title.trim() || null,
      aboutContent: editor.content,
      aboutAllowRawHtml: editor.allowRawHtml,
      aboutShowRawHtmlToc: showRawHtmlToc,
      aboutSeoTitle: seo.seoTitle.trim() || null,
      aboutSeoDescription: seo.seoDescription.trim() || null,
      aboutHideTitle: seo.hideTitle,
    },
    draft,
    publicRevision,
  });
  const showRichHtmlWarning = useMemo(
    () => !editor.allowRawHtml && detectStrippedRichHtml(editor.content),
    [editor.allowRawHtml, editor.content]
  );

  return (
    <div className="space-y-6" data-testid="about-editor-form">
      <AdminPageHeader title="關於我" description="編輯會自動儲存為草稿，發布後訪客才看得到。" actions={
        <RevisionHistory resource="about" name="關於我" unsaved={state.dirty} draft={{ revision: state.revision }}
          onReload={state.unsaved.reloadDiscardingChanges} />
      } />
      <DraftToolbar draft={state} canPublish={canPublish} />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <fieldset disabled={!state.hydrated} className="min-w-0 space-y-6">
          <Field label="標題" htmlFor="about-title">
            <input id="about-title" className={inputClass} value={title} maxLength={200}
              onChange={(e) => setTitle(e.target.value)} placeholder="關於我" />
          </Field>
          <AboutSeoFields value={seo} onChange={setSeo} />
          <ContentEditorField
            authoringMode={editor.authoringMode}
            onModeChange={editor.switchMode}
            pendingSwitchTarget={editor.pendingSwitchTarget}
            onConfirmPendingSwitch={editor.confirmPendingSwitch}
            onCancelPendingSwitch={editor.cancelPendingSwitch}
            content={editor.content}
            onContentChange={editor.setContent}
            allowRawHtml={editor.allowRawHtml}
            showRawHtmlToc={showRawHtmlToc}
            onShowRawHtmlTocChange={setShowRawHtmlToc}
            showRichHtmlWarning={showRichHtmlWarning}
          />
        </fieldset>
        <div className="min-w-0 xl:sticky xl:top-4">
          <DraftPreview page="about" version={state.version} />
        </div>
      </div>
    </div>
  );
}

const heading = "合作邀約";

/** 合作邀約仍是儲存即生效。 */
export function SitePageEditor({ initial }: { page: "collaboration"; initial: SitePageRecord }) {
  const [seoTitle, setSeoTitle] = useState(initial.seoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(initial.seoDescription ?? "");
  const [published, setPublished] = useState(initial.published);
  const router = useRouter();
  const [title, setTitle] = useState(initial.title ?? "");
  const editor = useAuthoringContent(initial.content ?? "", initial.allowRawHtml);
  const { content, authoringMode, allowRawHtml } = editor;
  const [showRawHtmlToc, setShowRawHtmlToc] = useState(initial.showRawHtmlToc ?? false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const stripConfirmation = useStripSaveConfirmation();
  const current = { title, content, authoringMode, showRawHtmlToc, seoTitle, seoDescription, published };
  const [saved, setSaved] = useState(current);
  const changed = JSON.stringify(current) !== JSON.stringify(saved);
  const unsaved = useUnsavedChanges(changed);

  /** 還原為上次儲存的內容；重新掛載編輯器，避免保留舊的輸入。 */
  function discard() {
    setTitle(saved.title);
    setShowRawHtmlToc(saved.showRawHtmlToc);
    setSeoTitle(saved.seoTitle);
    setSeoDescription(saved.seoDescription);
    setPublished(saved.published);
    editor.reset(saved.content, saved.authoringMode);
    setFeedback(null);
  }

  const showRichHtmlWarning = useMemo(
    () => !allowRawHtml && detectStrippedRichHtml(content),
    [allowRawHtml, content]
  );

  async function save() {
    setFeedback(null);
    if (!allowRawHtml && detectStrippedRichHtml(content) && !(await stripConfirmation.ask())) return;
    setSaving(true);
    try {
      const res = await fetch("/api/site-pages/collaboration", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || null,
          content,
          allowRawHtml,
          showRawHtmlToc,
          seoTitle: seoTitle.trim() || null,
          seoDescription: seoDescription.trim() || null,
          published,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.message || "儲存失敗");
      }
      setSaved(current);
      setFeedback({ tone: "success", message: "已儲存" });
      router.refresh();
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: requestErrorMessage(error, "儲存失敗") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="collaboration-editor-form">
      <AdminPageHeader title={heading} actions={<>
        <RevisionHistory resource="collaboration" name={heading} unsaved={changed} onReload={unsaved.reloadDiscardingChanges} />
        {changed ? <Button type="button" variant="ghost" onClick={() => unsaved.requestDiscard(discard)} disabled={saving}>取消變更</Button> : null}
        <Button type="button" onClick={save} disabled={saving}>
          {saving ? "儲存中..." : "儲存"}
        </Button>
      </>} />
      {feedback ? <AdminFeedback {...feedback} /> : null}
      <Field label="標題" htmlFor="collaboration-title">
        <input
          id="collaboration-title"
          className={inputClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={heading}
        />
      </Field>
      <Field label="SEO 標題" htmlFor="seo-title">
        <input id="seo-title" className={inputClass} value={seoTitle} onChange={e => setSeoTitle(e.target.value)} />
      </Field>
      <Field label="SEO 說明" htmlFor="seo-description">
        <textarea id="seo-description" className={inputClass} value={seoDescription} onChange={e => setSeoDescription(e.target.value)} />
      </Field>
      <label className="flex items-center gap-3">
        <input type="checkbox" checked={published} onChange={e => setPublished(e.target.checked)} />
        發布此頁
      </label>
      <ContentEditorField
        key={editor.editorVersion}
        authoringMode={authoringMode}
        onModeChange={editor.switchMode}
        pendingSwitchTarget={editor.pendingSwitchTarget}
        onConfirmPendingSwitch={editor.confirmPendingSwitch}
        onCancelPendingSwitch={editor.cancelPendingSwitch}
        content={content}
        onContentChange={editor.setContent}
        allowRawHtml={allowRawHtml}
        showRawHtmlToc={showRawHtmlToc}
        onShowRawHtmlTocChange={setShowRawHtmlToc}
        showRichHtmlWarning={showRichHtmlWarning}
      />
      {stripConfirmation.dialog}
      {unsaved.dialog}
    </div>
  );
}
