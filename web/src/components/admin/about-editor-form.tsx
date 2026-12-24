"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { RevisionHistory } from "@/components/admin/revision-history";
import { useUnsavedChanges } from "@/components/admin/use-unsaved-changes";
import { Field } from "@/components/admin/post-form/field";
import { ContentEditorField } from "@/components/admin/post-form/content-editor-field";
import { type AuthoringMode } from "@/components/admin/post-form/mode-selector";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";
import type { SitePageRecord } from "@/modules/site-pages";
import { useStripSaveConfirmation } from "./use-strip-save-confirmation";

type AboutInitial = {
  aboutTitle: string | null;
  aboutContent: string | null;
  aboutAllowRawHtml: boolean;
  aboutShowRawHtmlToc: boolean;
};

export function AboutEditorForm({ initial }: { initial: AboutInitial }) {
  return (
    <SitePageEditor
      page="about"
      initial={{
        title: initial.aboutTitle,
        content: initial.aboutContent,
        allowRawHtml: initial.aboutAllowRawHtml,
        showRawHtmlToc: initial.aboutShowRawHtmlToc,
      }}
    />
  );
}

type Props =
  | { page: "about"; initial: Pick<SitePageRecord, "title" | "content" | "allowRawHtml" | "showRawHtmlToc"> }
  | { page: "collaboration"; initial: SitePageRecord };

const inputClass = "w-full admin-input";

export function SitePageEditor({ page, initial }: Props) {
  const collaboration = page === "collaboration";
  const heading = collaboration ? "合作邀約" : "關於我";
  const [seoTitle, setSeoTitle] = useState(collaboration ? initial.seoTitle ?? "" : "");
  const [seoDescription, setSeoDescription] = useState(collaboration ? initial.seoDescription ?? "" : "");
  const [published, setPublished] = useState(collaboration && initial.published);
  const router = useRouter();
  const [title, setTitle] = useState(initial.title ?? "");
  const [content, setContent] = useState(initial.content ?? "");
  const [authoringMode, setAuthoringMode] = useState<AuthoringMode>(
    initial.allowRawHtml ? "raw" : "visual"
  );
  const allowRawHtml = authoringMode === "raw";
  const draftsRef = useRef<{ visual: string | null; raw: string | null }>({
    visual: initial.allowRawHtml ? null : (initial.content ?? ""),
    raw: initial.allowRawHtml ? (initial.content ?? "") : null,
  });
  const [pendingSwitchTarget, setPendingSwitchTarget] = useState<AuthoringMode | null>(null);
  const [showRawHtmlToc, setShowRawHtmlToc] = useState(initial.showRawHtmlToc ?? false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const stripConfirmation = useStripSaveConfirmation();
  const current = { title, content, authoringMode, showRawHtmlToc, seoTitle, seoDescription, published };
  const [saved, setSaved] = useState(current);
  const [editorVersion, setEditorVersion] = useState(0);
  const changed = JSON.stringify(current) !== JSON.stringify(saved);
  const unsaved = useUnsavedChanges(changed);

  /** 還原為上次儲存的內容；重新掛載編輯器，避免保留舊的輸入。 */
  function discard() {
    setTitle(saved.title);
    setContent(saved.content);
    setAuthoringMode(saved.authoringMode);
    setShowRawHtmlToc(saved.showRawHtmlToc);
    setSeoTitle(saved.seoTitle);
    setSeoDescription(saved.seoDescription);
    setPublished(saved.published);
    draftsRef.current = { visual: null, raw: null, [saved.authoringMode]: saved.content };
    setPendingSwitchTarget(null);
    setFeedback(null);
    setEditorVersion((version) => version + 1);
  }

  const showRichHtmlWarning = useMemo(
    () => !allowRawHtml && detectStrippedRichHtml(content),
    [allowRawHtml, content]
  );

  function performSwitch(target: AuthoringMode) {
    draftsRef.current[authoringMode] = content;
    const nextDraft = draftsRef.current[target] ?? content;
    draftsRef.current[target] = nextDraft;
    setContent(nextDraft);
    setAuthoringMode(target);
  }
  function switchMode(target: AuthoringMode) {
    if (target === authoringMode) return;
    if (authoringMode === "raw" && target === "visual" && detectStrippedRichHtml(content)) {
      setPendingSwitchTarget(target);
      return;
    }
    performSwitch(target);
  }
  function confirmPendingSwitch() {
    if (!pendingSwitchTarget) return;
    performSwitch(pendingSwitchTarget);
    setPendingSwitchTarget(null);
  }
  function cancelPendingSwitch() {
    setPendingSwitchTarget(null);
  }

  async function save() {
    setFeedback(null);
    if (!allowRawHtml && detectStrippedRichHtml(content) && !(await stripConfirmation.ask())) return;
    setSaving(true);
    try {
      const payload = collaboration ? {
        title: title.trim() || null,
        content,
        allowRawHtml,
        showRawHtmlToc,
        seoTitle: seoTitle.trim() || null,
        seoDescription: seoDescription.trim() || null,
        published,
      } : {
        aboutTitle: title.trim() ? title.trim() : null,
        aboutContent: content,
        aboutAllowRawHtml: allowRawHtml,
        aboutShowRawHtmlToc: showRawHtmlToc,
      };
      const res = await fetch(collaboration ? "/api/site-pages/collaboration" : "/api/site-settings/about", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.message || "儲存失敗");
      }
      setSaved(current);
      setFeedback({ tone: "success", message: "已儲存" });
      router.refresh();
    } catch (error: unknown) {
      setFeedback({ tone: "error", message: error instanceof Error ? error.message : "儲存失敗" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6" data-testid={`${page}-editor-form`}>
      <AdminPageHeader title={heading} actions={<>
        <RevisionHistory resource={page} name={heading} unsaved={changed} onReload={unsaved.reloadDiscardingChanges} />
        {changed ? <Button type="button" variant="ghost" onClick={() => unsaved.requestDiscard(discard)} disabled={saving}>取消變更</Button> : null}
        <Button type="button" onClick={save} disabled={saving}>
          {saving ? "儲存中..." : "儲存"}
        </Button>
      </>} />
      {feedback ? <AdminFeedback {...feedback} /> : null}
      <Field label="標題" htmlFor={`${page}-title`}>
        <input
          id={`${page}-title`}
          className={inputClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={heading}
        />
      </Field>
      {collaboration && (
        <>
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
        </>
      )}
      <ContentEditorField
        key={editorVersion}
        authoringMode={authoringMode}
        onModeChange={switchMode}
        pendingSwitchTarget={pendingSwitchTarget}
        onConfirmPendingSwitch={confirmPendingSwitch}
        onCancelPendingSwitch={cancelPendingSwitch}
        content={content}
        onContentChange={setContent}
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
