import {
  HOME_SECTION_FIELDS, HOME_SECTION_LABELS, isSafeHref, requiresTitle, type HomeSection,
} from "@/modules/site-appearance/client";
import { CoverOverride } from "./cover-override";
import { Categories, Featured, type Category, type Post } from "./selection";
import { SectionImage } from "./section-image";

export type Choices = {
  categories: Category[]; posts: Post[];
  /** 目前可指定的已公開案例。 */
  cases?: Array<{ id: string; title: string }>;
  /** 已儲存的精選案例不顯示的原因。 */
  caseProblem?: { id: string; reason: string } | null;
  casesClosed?: boolean;
};

/** 精選案例的選擇與不顯示原因。 */
export function CaseChoice({ id, error, caseId, onChange, cases = [], caseProblem, casesClosed }: Pick<Choices, "cases" | "caseProblem" | "casesClosed"> & {
  /** 發布被拒的原因；與選單關聯。 */
  id?: string; error?: string | null;
  caseId: string; onChange: (caseId: string) => void;
}) {
  const listed = cases.some(({ id }) => id === caseId);
  // 不在清單不代表未公開（清單有筆數上限），是否顯示以伺服器給的原因為準
  const reason = caseProblem?.id === caseId ? caseProblem.reason : null;
  return (
    <>
      <label>指定案例
        <select id={id} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
          className="block w-full rounded-lg border border-control p-2" value={caseId} onChange={(event) => onChange(event.target.value)}>
          <option value="">未指定</option>
          {caseId && !listed ? <option value={caseId}>（目前指定的案例{reason ? "，未公開" : ""}）</option> : null}
          {cases.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select>
      </label>
      {error && <p id={`${id}-error`} className="text-danger">{error}</p>}
      {casesClosed ? <p className="text-warning">案例頁已關閉，前台不顯示這個區塊。</p>
        : !caseId ? <p className="text-warning">未指定案例，前台不顯示這個區塊。</p>
        : reason ? <p className="text-warning">{reason}，前台不顯示這個區塊。</p>
        : null}
    </>
  );
}

/** 發布會被拒的連結：缺文字，或網址不安全。 */
export const hasInvalidLinks = ({ links }: HomeSection) => links.some(({ label, href }) => (
  (!label.trim() && Boolean(href.trim())) || !isSafeHref(href.trim())
));

/** 區塊的連結列；固定列數讓管理者可先填後面的連結。 */
export function LinkFields({ section, update }: { section: HomeSection; update: (patch: Partial<HomeSection>) => void }) {
  const links = Array.from({ length: HOME_SECTION_FIELDS[section.key].links ?? 0 }, (_, i) => section.links[i] ?? { label: "", href: "" });

  function editLink(index: number, patch: Partial<HomeSection["links"][number]>) {
    update({ links: links.map((link, i) => i === index ? { ...link, ...patch } : link) });
  }

  return links.map((link, index) => (
    <fieldset key={index}>
      <legend>連結 {index + 1}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>文字<input required={!!link.href.trim()} pattern={link.href.trim() ? ".*\\S.*" : undefined} maxLength={40} value={link.label} onChange={e => editLink(index, { label: e.target.value })} /></label>
        <label>網址
          {/* 讓發布前的欄位檢查找得到不安全的網址 */}
          <input ref={(input) => input?.setCustomValidity(isSafeHref(link.href.trim()) ? "" : "連結須為站內路徑、https 網址或 mailto")}
            value={link.href} onChange={e => editLink(index, { href: e.target.value })} />
          {section.key === "latest" && <span className="text-xs text-base-300">留空時連到文章總覽</span>}
          {section.key === "life" && <span className="text-xs text-base-300">留空時連到生活分類</span>}
        </label>
      </div>
    </fieldset>
  ));
}

/** 依區塊支援的欄位顯示設定，保留未編輯的內容。 */
export function SectionFields({ section, update, categories, posts, cases, caseProblem, casesClosed }: Choices & {
  section: HomeSection; update: (patch: Partial<HomeSection>) => void;
}) {
  const fields = HOME_SECTION_FIELDS[section.key];
  const name = HOME_SECTION_LABELS[section.key];
  const titleRequired = requiresTitle(section);
  const purpose = section.key === "life" ? "LIFE" : "PROFESSIONAL";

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
      <label>標題{titleRequired && "（必填）"}
        <input aria-label={name + "標題"} maxLength={80} value={section.title} required={titleRequired}
          pattern={titleRequired ? ".*\\S.*" : undefined} aria-invalid={titleRequired && !section.title.trim()}
          onChange={e => update({ title: e.target.value })} />
      </label>
      {fields.description && <label>描述<textarea rows={3} maxLength={400} value={section.description} onChange={e => update({ description: e.target.value })} /></label>}
      {fields.image && <>
        <SectionImage name={name} value={section.image}
          onChange={(image, change) => update(change?.sameImage ? { image } : { image, imageAlt: "" })}
          onPick={({ src, alt }) => update({ image: src, imageAlt: alt })} />
        <label>圖片替代文字<input maxLength={120} value={section.imageAlt} onChange={e => update({ imageAlt: e.target.value })} /></label>
      </>}
      <LinkFields section={section} update={update} />
      {fields.count && <label>篇數<input type="number" min={1} max={12} required value={section.count || ""}
        onChange={e => update({ count: Number(e.target.value) })} /></label>}
      {fields.categories && <Categories categories={categories} purpose={purpose} sortable={section.key === "topics"}
        ids={section.categoryIds} onChange={categoryIds => update({ categoryIds })} />}
      {fields.posts && <Featured posts={posts} ids={section.postIds} extra={coverFor} onChange={postIds => update({
        postIds, coverOverrides: section.coverOverrides.filter((cover) => postIds.includes(cover.postId)),
      })} />}
      {fields.featuredCase && <CaseChoice caseId={section.caseId} onChange={caseId => update({ caseId })}
        cases={cases} caseProblem={caseProblem} casesClosed={casesClosed} />}
      {fields.excludeFeatured && (
        <label><input type="checkbox" checked={section.excludeFeatured}
          onChange={e => update({ excludeFeatured: e.target.checked })} /> 排除編輯精選</label>
      )}
    </>
  );
}
