import { HOME_SECTION_FIELDS, HOME_SECTION_LABELS, type HomeSection } from "@/modules/site-appearance/client";
import { CoverOverride } from "./cover-override";
import { Categories, Featured, type Category, type Post } from "./selection";
import { SectionImage } from "./section-image";

export type Choices = { categories: Category[]; posts: Post[] };

/** 依區塊支援的欄位顯示設定，保留未編輯的內容。 */
export function SectionFields({ section, update, categories, posts }: Choices & {
  section: HomeSection; update: (patch: Partial<HomeSection>) => void;
}) {
  const fields = HOME_SECTION_FIELDS[section.key];
  const name = HOME_SECTION_LABELS[section.key];
  const links = Array.from({ length: fields.links ?? 0 }, (_, i) => section.links[i] ?? { label: "", href: "" });
  const purpose = section.key === "life" ? "LIFE" : "PROFESSIONAL";

  /** 固定列數讓管理者可先填後面的連結。 */
  function editLink(index: number, patch: Partial<HomeSection["links"][number]>) {
    update({ links: links.map((link, i) => i === index ? { ...link, ...patch } : link) });
  }

  /** 依文章識別碼更新專用封面，排序精選後仍對應同一篇。 */
  function coverFor(postId: string, title: string) {
    const current = section.coverOverrides.find((cover) => cover.postId === postId) ?? { image: "", imageAlt: "" };
    return (
      <CoverOverride name={title} cover={current} onChange={(cover) => update({
        coverOverrides: [...section.coverOverrides.filter((item) => item.postId !== postId), { postId, ...cover }],
      })} />
    );
  }

  return (
    <>
      <label>眉標<input maxLength={60} value={section.eyebrow} onChange={e => update({ eyebrow: e.target.value })} /></label>
      {fields.sticker && <label>貼紙文字<input maxLength={40} value={section.sticker} onChange={e => update({ sticker: e.target.value })} /></label>}
      <label>標題<input aria-label={name + "標題"} maxLength={80} value={section.title} onChange={e => update({ title: e.target.value })} /></label>
      {fields.description && <label>描述<textarea rows={3} maxLength={400} value={section.description} onChange={e => update({ description: e.target.value })} /></label>}
      {fields.image && <>
        <SectionImage name={name} value={section.image}
          onChange={(image, change) => update(change?.sameImage ? { image } : { image, imageAlt: "" })}
          onPick={({ src, alt }) => update({ image: src, imageAlt: alt })} />
        <label>圖片替代文字<input maxLength={120} value={section.imageAlt} onChange={e => update({ imageAlt: e.target.value })} /></label>
      </>}
      {links.map((link, index) => (
        <fieldset key={index}>
          <legend>連結 {index + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>文字<input required={!!link.href.trim()} pattern={link.href.trim() ? ".*\\S.*" : undefined} maxLength={40} value={link.label} onChange={e => editLink(index, { label: e.target.value })} /></label>
            <label>網址<input value={link.href} onChange={e => editLink(index, { href: e.target.value })} />
              {section.key === "latest" && <span className="text-xs text-base-300">留空時連到文章總覽</span>}
              {section.key === "life" && <span className="text-xs text-base-300">留空時連到生活分類</span>}
            </label>
          </div>
        </fieldset>
      ))}
      {fields.count && <label>篇數<input type="number" min={1} max={12} required value={section.count || ""}
        onChange={e => update({ count: Number(e.target.value) })} /></label>}
      {fields.categories && <Categories categories={categories} purpose={purpose} sortable={section.key === "topics"}
        ids={section.categoryIds} onChange={categoryIds => update({ categoryIds })} />}
      {fields.posts && <Featured posts={posts} ids={section.postIds} extra={coverFor} onChange={postIds => update({
        postIds, coverOverrides: section.coverOverrides.filter((cover) => postIds.includes(cover.postId)),
      })} />}
      {fields.excludeFeatured && (
        <label><input type="checkbox" checked={section.excludeFeatured}
          onChange={e => update({ excludeFeatured: e.target.checked })} /> 排除編輯精選</label>
      )}
    </>
  );
}
