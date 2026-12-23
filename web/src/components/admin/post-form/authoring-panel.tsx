"use client";

import { slugError } from "@/lib/validations/slug.schema";
import { Field } from "./field";
import { type AuthoringMode } from "./mode-selector";
import { ContentEditorField } from "./content-editor-field";
import type { FieldError, PostField } from "./field-error";

type AuthoringPanelProps = {
  title: string;
  onTitleChange: (value: string) => void;
  slug: string;
  onSlugChange: (value: string) => void;
  excerpt: string;
  onExcerptChange: (value: string) => void;
  authoringMode: AuthoringMode;
  onModeChange: (mode: AuthoringMode) => void;
  pendingSwitchTarget: AuthoringMode | null;
  onConfirmPendingSwitch: () => void;
  onCancelPendingSwitch: () => void;
  content: string;
  onContentChange: (value: string) => void;
  allowRawHtml: boolean;
  showRawHtmlToc: boolean;
  onShowRawHtmlTocChange: (value: boolean) => void;
  showRichHtmlWarning: boolean;
  fieldError?: FieldError | null;
};

/**
 * 主要撰寫欄：標題、Slug、摘要、模式選擇器、內容編輯器。
 */
export function AuthoringPanel({
  title,
  onTitleChange,
  slug,
  onSlugChange,
  excerpt,
  onExcerptChange,
  authoringMode,
  onModeChange,
  pendingSwitchTarget,
  onConfirmPendingSwitch,
  onCancelPendingSwitch,
  content,
  onContentChange,
  allowRawHtml,
  showRawHtmlToc,
  onShowRawHtmlTocChange,
  showRichHtmlWarning,
  fieldError,
}: AuthoringPanelProps) {
  const errorFor = (field: PostField) => (fieldError?.field === field ? fieldError.message : undefined);
  const titleError = errorFor("title");
  const slugFieldError = errorFor("slug");
  const excerptError = errorFor("excerpt");
  return (
    <div data-testid="post-form-main" className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        {/* 標題 */}
        <Field label="標題" htmlFor="post-title" error={titleError} errorId="post-title-error">
          <input
            id="post-title"
            aria-invalid={titleError ? true : undefined}
            aria-describedby={titleError ? "post-title-error" : undefined}
            className="w-full rounded-xl border border-control bg-white px-4 py-3 text-sm text-primary"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder="文章標題"
          />
        </Field>

        {/* Slug */}
        <Field label="Slug（網址）" htmlFor="post-slug" error={slugFieldError} errorId="post-slug-error">
          <input
            id="post-slug"
            aria-invalid={slugFieldError ? true : undefined}
            aria-describedby={slugFieldError ? "post-slug-error" : undefined}
            className="w-full rounded-xl border border-control bg-white px-4 py-3 text-sm text-primary"
            value={slug}
            onChange={(e) => onSlugChange(e.target.value)}
            placeholder="例如：my-first-post"
          />
          {slug && !slugFieldError && <span className="text-sm text-red-600">{slugError(slug)}</span>}
        </Field>
      </div>

      {/* 摘要 */}
      <Field label="摘要" htmlFor="post-excerpt" error={excerptError} errorId="post-excerpt-error">
        <textarea
          id="post-excerpt"
          aria-invalid={excerptError ? true : undefined}
          aria-describedby={excerptError ? "post-excerpt-error" : undefined}
          className="w-full rounded-xl border border-control bg-white px-4 py-3 text-sm text-primary"
          value={excerpt}
          onChange={(e) => onExcerptChange(e.target.value)}
          rows={3}
          placeholder="列表與 SEO 使用"
        />
      </Field>

      <ContentEditorField
        authoringMode={authoringMode}
        onModeChange={onModeChange}
        pendingSwitchTarget={pendingSwitchTarget}
        onConfirmPendingSwitch={onConfirmPendingSwitch}
        onCancelPendingSwitch={onCancelPendingSwitch}
        content={content}
        onContentChange={onContentChange}
        allowRawHtml={allowRawHtml}
        showRawHtmlToc={showRawHtmlToc}
        onShowRawHtmlTocChange={onShowRawHtmlTocChange}
        showRichHtmlWarning={showRichHtmlWarning}
        error={errorFor("content")}
      />
    </div>
  );
}
