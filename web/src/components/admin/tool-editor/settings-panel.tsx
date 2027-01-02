import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SLUG_HINT, type Tool } from "@/modules/tools/client";
import { Field } from "../field";
import { MediaPicker } from "../media-picker";
import { inputClass, ToolField, useProblem } from "./field";

type PostOption = { id: string; title: string };

function NextPostPicker({ posts, postId, onChange }: {
  posts: PostOption[];
  postId: string;
  onChange: (postId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const { invalid, describedBy } = useProblem("next.postId");
  const keyword = search.toLowerCase();
  const matches = posts.filter((post) => post.id === postId || post.title.toLowerCase().includes(keyword));
  return (
    <>
      <ToolField name="post-search" label="以標題搜尋文章" value={search} onChange={setSearch} />
      <Field label="選擇文章" htmlFor="tool-next.postId">
        <select id="tool-next.postId" className={inputClass} value={postId} aria-invalid={invalid || undefined}
          aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)}>
          <option value="">請選擇文章</option>
          {postId && !posts.some((post) => post.id === postId) && (
            <option value={postId}>原本選的文章已下架或刪除</option>
          )}
          {matches.map((post) => <option key={post.id} value={post.id}>{post.title}</option>)}
        </select>
      </Field>
    </>
  );
}

export function SettingsPanel({ tool, posts, updateSlug, updateContent }: {
  tool: Tool;
  posts: PostOption[];
  updateSlug: (slug: string) => void;
  updateContent: (patch: Record<string, unknown>) => void;
}) {
  const { next, seoTitle, seoDescription, ogImage } = tool.content;
  const image = useProblem("ogImage");
  return (
    <>
      <ToolField name="slug" label="代稱" value={tool.slug} maxLength={80} onChange={updateSlug} hint={SLUG_HINT} />
      <Field label="用完之後看什麼" htmlFor="tool-next">
        <select
          id="tool-next"
          className={inputClass}
          value={next.type}
          onChange={(event) => {
            const type = event.target.value;
            updateContent({ next: type === "post" ? { type, postId: "" } : { type } });
          }}
        >
          <option value="none">不指定</option>
          <option value="services">服務項目</option>
          <option value="post">一篇已發布文章</option>
        </select>
      </Field>
      {next.type === "post" && (
        <NextPostPicker posts={posts} postId={next.postId}
          onChange={(postId) => updateContent({ next: { type: "post", postId } })} />
      )}
      <ToolField name="seoTitle" label="搜尋標題" value={seoTitle} maxLength={100}
        onChange={(value) => updateContent({ seoTitle: value })} />
      <ToolField name="seoDescription" label="搜尋描述" value={seoDescription} maxLength={300} multiline
        onChange={(value) => updateContent({ seoDescription: value })} />
      <div id="tool-ogImage" tabIndex={-1} role="group" aria-labelledby="tool-ogImage-label"
        aria-describedby={image.describedBy}
        className={`flex flex-wrap items-center gap-2 ${image.invalid ? "rounded-lg border border-danger p-2" : ""}`}>
        <p id="tool-ogImage-label" className="w-full text-sm font-semibold text-primary">分享圖</p>
        <MediaPicker purpose="sharing" onSelect={({ src }) => updateContent({ ogImage: src })} />
        {ogImage && (
          <>
            <Image unoptimized src={ogImage} alt="分享圖預覽" width={240} height={135}
              className="h-auto max-w-full rounded-lg" />
            <Button type="button" variant="secondary" onClick={() => updateContent({ ogImage: "" })}>
              移除分享圖
            </Button>
          </>
        )}
      </div>
    </>
  );
}
