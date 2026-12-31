"use client";

import { Button } from "@/components/ui/button";
import { resolveSearchSharing } from "@/lib/frontend/search-sharing";
import { contentPath } from "@/lib/utils/url";
import type { PostType } from "@/modules/posts";
import { MediaPicker } from "../media-picker";
import { Field } from "./field";

export type SearchSharingCardProps = {
  type: PostType;
  slug: string;
  coverImage: string;
  seoTitle: string;
  onSeoTitleChange: (value: string) => void;
  seoDescription: string;
  onSeoDescriptionChange: (value: string) => void;
  ogImage: string;
  onOgImageChange: (value: string) => void;
  title: string;
  excerpt: string;
};

export function SearchSharingCard(props: SearchSharingCardProps) {
  const { seoTitle, seoDescription, ogImage, onSeoTitleChange, onSeoDescriptionChange, onOgImageChange } = props;
  const preview = resolveSearchSharing(props);
  const custom = [
    seoTitle.trim() && "搜尋標題",
    seoDescription.trim() && "搜尋描述",
    ogImage.trim() && "分享圖片",
  ].filter(Boolean);

  return (
    <details className="rounded-2xl border border-line bg-base-50 p-4">
      <summary className="cursor-pointer text-sm font-semibold text-primary">
        搜尋與分享
        <span className="mt-1 block text-xs font-normal text-base-300">
          {custom.length ? `已自訂：${custom.join("、")}` : "使用標題、摘要與封面"}
        </span>
      </summary>
      <div className="mt-4 space-y-4">
        <div data-testid="seo-preview" className="space-y-3 rounded-lg border border-line bg-surface p-3 text-xs text-base-300">
          <section>
            <h3 className="font-semibold">Google 搜尋預覽</h3>
            <p className="mt-2 truncate">{contentPath(props.slug.trim(), props.type)}</p>
            <p className="truncate text-base text-info">{preview.title}</p>
            <p className="line-clamp-2">{preview.description}</p>
          </section>
          <section className="border-t border-line pt-3">
            <h3 className="mb-2 font-semibold">社群分享預覽</h3>
            {preview.ogImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview.ogImage} alt="分享圖片預覽" className="aspect-video w-full rounded-lg object-cover" />
            ) : <p>將使用網站預設圖片</p>}
            <p className="mt-2 truncate text-sm font-semibold text-primary">{preview.title}</p>
            <p className="line-clamp-2">{preview.description}</p>
          </section>
        </div>
        <Field label="搜尋標題" htmlFor="seo-title">
          <input
            id="seo-title"
            className="w-full admin-input"
            value={seoTitle}
            onChange={(e) => onSeoTitleChange(e.target.value)}
            placeholder="自訂搜尋引擎標題（留空使用文章標題）"
          />
          <div className="text-xs text-base-300">搜尋標題字數：{seoTitle.length}</div>
        </Field>
        <Field label="搜尋描述" htmlFor="seo-description">
          <textarea
            id="seo-description"
            className="w-full admin-input"
            rows={2}
            value={seoDescription}
            onChange={(e) => onSeoDescriptionChange(e.target.value)}
            placeholder="自訂搜尋引擎描述（留空使用摘要）"
          />
          <div className="text-xs text-base-300">搜尋描述字數：{seoDescription.length}</div>
        </Field>
        <Field label="分享圖片">
          {ogImage.trim() && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={ogImage} alt="分享圖片縮圖" className="h-16 w-24 rounded-lg object-cover" />
          )}
          <div className="flex flex-wrap gap-2">
            <MediaPicker purpose="sharing" onSelect={({ src }) => onOgImageChange(src)} />
            {ogImage.trim() && (
              <Button type="button" variant="secondary" onClick={() => onOgImageChange("")}>
                移除，改用封面
              </Button>
            )}
          </div>
        </Field>
      </div>
    </details>
  );
}
