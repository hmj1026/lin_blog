"use client";

import type { PostType } from "@/modules/posts";
import { Field } from "./field";
import { Picker } from "./picker";
import { CoverUploader } from "./cover-uploader";
import { MediaPicker } from "../media-picker";
import { ALT_TEXT_MAX_LENGTH } from "@/modules/media/presentation/media-filters";
import { isFutureTime } from "./utils";
import type { PostStatus, CategoryOption, TagOption } from "./types";

type SettingsPanelProps = {
  type: PostType;
  onTypeChange: (type: PostType) => void;
  status: PostStatus;
  onStatusChange: (status: PostStatus) => void;
  publishedAt: string;
  onPublishedAtChange: (value: string) => void;
  publishedAtPreview: string;
  timeFormat: "24h" | "12h";
  onTimeFormatChange: (format: "24h" | "12h") => void;
  coverImage: string;
  onCoverChange: (url: string) => void;
  onCoverError: (message: string) => void;
  coverImageAlt: string;
  onCoverImageAltChange: (value: string) => void;
  readingTime: string;
  onReadingTimeChange: (value: string) => void;
  featured: boolean;
  onFeaturedChange: (value: boolean) => void;
  categories: CategoryOption[];
  categoryIds: string[];
  onCategoryToggle: (id: string) => void;
  tags: TagOption[];
  tagIds: string[];
  onTagToggle: (id: string) => void;
  seoTitle: string;
  onSeoTitleChange: (value: string) => void;
  seoDescription: string;
  onSeoDescriptionChange: (value: string) => void;
  ogImage: string;
  onOgImageChange: (value: string) => void;
  previewTitle: string;
  previewDescription: string;
  estimatedReadingMinutes: number;
  publishedAtError?: string;
};

/**
 * 設定欄：發佈狀態/時間、封面、精選、閱讀時間、分類、標籤、SEO。
 */
export function SettingsPanel({
  type,
  onTypeChange,
  status,
  onStatusChange,
  publishedAt,
  onPublishedAtChange,
  publishedAtPreview,
  timeFormat,
  onTimeFormatChange,
  coverImage,
  onCoverChange,
  onCoverError,
  coverImageAlt,
  onCoverImageAltChange,
  readingTime,
  onReadingTimeChange,
  featured,
  onFeaturedChange,
  categories,
  categoryIds,
  onCategoryToggle,
  tags,
  tagIds,
  onTagToggle,
  seoTitle,
  onSeoTitleChange,
  seoDescription,
  onSeoDescriptionChange,
  ogImage,
  onOgImageChange,
  previewTitle,
  previewDescription,
  estimatedReadingMinutes,
  publishedAtError,
}: SettingsPanelProps) {
  const waiting = status !== "DRAFT" && isFutureTime(publishedAt);
  const purposes = new Set(categories.filter(c => categoryIds.includes(c.id)).map(c => c.purpose));
  return (
    <div data-testid="post-form-settings" className="space-y-6">
      {/* 狀態與發佈時間 */}
      <div className="grid gap-4">
        <Field label="類型" htmlFor="post-type">
          <select id="post-type" value={type} onChange={event => {
              // 點選選單不一定讓控制項取得焦點；確認視窗關閉後要能返回這裡
              event.currentTarget.focus();
              onTypeChange(event.target.value as PostType);
            }}
            className="admin-input" aria-describedby="post-type-description">
            <option value="ARTICLE">文章</option>
            <option value="CASE">實戰案例</option>
          </select>
          <p id="post-type-description" className="text-xs text-base-300">
            實戰案例會出現在 /cases，不會出現在文章列表、分類、標籤與 RSS。
          </p>
        </Field>
        <Field label="狀態">
          <div className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2 text-sm text-primary">
              <input
                type="radio"
                className="h-4 w-4 accent-primary"
                checked={status === "DRAFT"}
                onChange={() => onStatusChange("DRAFT")}
              />
              草稿
            </label>
            <label className="flex items-center gap-2 text-sm text-primary">
              <input
                type="radio"
                className="h-4 w-4 accent-primary"
                checked={status !== "DRAFT"}
                onChange={() => onStatusChange("PUBLISHED")}
              />
              已發佈
            </label>
          </div>
          {waiting ? <p className="text-xs text-base-300">發佈時間未到，儲存後列為「已排程」，時間到才會公開。</p> : null}
        </Field>
        <Field label="發佈時間（可空）" htmlFor="post-published-at" error={publishedAtError} errorId="post-published-at-error">
          <div className="space-y-2">
            <input
              type="datetime-local"
              step={1}
              id="post-published-at"
              aria-invalid={publishedAtError ? true : undefined}
              aria-describedby={publishedAtError ? "post-published-at-error" : undefined}
              className="w-full admin-input"
              value={publishedAt}
              onChange={(e) => onPublishedAtChange(e.target.value)}
            />
            <div className="flex items-center justify-between text-xs text-base-300">
              <div>{publishedAtPreview ? `顯示：${publishedAtPreview}` : "未設定"}</div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-primary"
                  checked={timeFormat === "12h"}
                  onChange={(e) => onTimeFormatChange(e.target.checked ? "12h" : "24h")}
                />
                AM/PM
              </label>
            </div>
          </div>
        </Field>
      </div>

      {/* 封面上傳 */}
      <CoverUploader square coverImage={coverImage} onError={onCoverError}
        onCoverChange={(url, change) => {
          onCoverChange(url);
          // 換了另一張圖，原本的描述不再適用
          if (!change?.sameImage) onCoverImageAltChange("");
        }}
        onPick={({ src, alt }) => {
          onCoverChange(src);
          onCoverImageAltChange(alt);
        }} />
      <Field label="封面替代文字" htmlFor="post-cover-alt">
        <input
          id="post-cover-alt"
          className="w-full admin-input"
          maxLength={ALT_TEXT_MAX_LENGTH}
          value={coverImageAlt}
          onChange={(e) => onCoverImageAltChange(e.target.value)}
          placeholder="描述封面圖片（留空使用文章標題）"
        />
      </Field>

      {/* 閱讀時間與精選 */}
      <div className="grid gap-4">
        <Field label="閱讀時間（可空）" htmlFor="post-reading-time">
          <input
            id="post-reading-time"
            className="w-full admin-input"
            value={readingTime}
            onChange={(e) => onReadingTimeChange(e.target.value)}
            placeholder="例如：8 分鐘"
          />
          <div className="text-xs text-base-300">預估閱讀時間：{estimatedReadingMinutes} 分鐘</div>
        </Field>
        <label className="flex items-center gap-3 text-sm text-primary">
          <input
            type="checkbox"
            className="h-4 w-4 accent-primary"
            checked={featured}
            onChange={(e) => onFeaturedChange(e.target.checked)}
          />
          精選文章（首頁 Featured）
        </label>
      </div>

      <Picker
        title="分類（可多選）"
        options={categories}
        selected={categoryIds}
        onToggle={onCategoryToggle}
        searchLabel="搜尋分類"
      />
      {type === "ARTICLE" && purposes.has("PROFESSIONAL") && purposes.has("LIFE") && (
        <p role="status" className="text-sm text-primary">這篇文章同時屬於專業與生活分類，編輯風首頁只會把它當作生活文章。</p>
      )}
      <Picker title="標籤（可多選）" options={tags} selected={tagIds} onToggle={onTagToggle} searchLabel="搜尋標籤" />

      {/* SEO 設定 */}
      <div className="rounded-2xl border border-line bg-base-50 p-4 space-y-4">
        <div className="text-sm font-semibold text-primary">SEO 設定（選填）</div>
        <Field label="SEO 標題" htmlFor="seo-title">
          <input
            id="seo-title"
            className="w-full admin-input"
            value={seoTitle}
            onChange={(e) => onSeoTitleChange(e.target.value)}
            placeholder="自訂搜尋引擎標題（留空使用文章標題）"
          />
          <div className="text-xs text-base-300">SEO 標題字數：{seoTitle.length}</div>
        </Field>
        <Field label="SEO 描述" htmlFor="seo-description">
          <textarea
            id="seo-description"
            className="w-full admin-input"
            rows={2}
            value={seoDescription}
            onChange={(e) => onSeoDescriptionChange(e.target.value)}
            placeholder="自訂搜尋引擎描述（留空使用摘要）"
          />
          <div className="text-xs text-base-300">SEO 描述字數：{seoDescription.length}</div>
        </Field>
        <Field label="OG 圖片" htmlFor="og-image">
          <input
            id="og-image"
            className="w-full admin-input"
            value={ogImage}
            onChange={(e) => onOgImageChange(e.target.value)}
            placeholder="社群分享縮圖網址（留空使用封面）"
          />
          <MediaPicker label="社群分享圖" onSelect={({ src }) => onOgImageChange(src)} />
        </Field>
        <div data-testid="seo-preview" className="rounded-lg border border-line bg-surface p-3">
          <div className="truncate text-base text-info">{seoTitle || previewTitle || "文章標題"}</div>
          <div className="mt-1 line-clamp-2 text-xs text-base-300">{seoDescription || previewDescription || "文章摘要"}</div>
        </div>
      </div>
    </div>
  );
}
