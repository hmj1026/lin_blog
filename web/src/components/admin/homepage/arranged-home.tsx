import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { isSiteImage } from "@/lib/frontend/site-identity";
import {
  ARRANGEMENT_DECLARATIONS, HOME_SECTION_LABELS, LAYOUT_BLOCK_LABELS, LAYOUT_OPTION_LABELS, requiresTitle,
  type ArrangedLayout, type HomeSection, type HomeSectionKey, type LayoutArrangement, type LayoutBlockKey, type SectionExtras,
} from "@/modules/site-appearance/client";
import { CENTER, FocusPicker } from "./focus-picker";
import { MoveButtons } from "./move-buttons";
import type { Service } from "./placement-fields";
import { hasInvalidLinks, LinkFields, SectionFields, type Choices } from "./section-fields";
import { Featured } from "./selection";

const MAX_SERVICES = 5;

/** 沿用共用首頁區塊內容的版型區塊。 */
const SHARED: Partial<Record<LayoutBlockKey, HomeSectionKey>> = {
  hero: "hero", content: "featured", cases: "cases", about: "about", life: "life",
};

type ServicesExtra = NonNullable<SectionExtras["services"]>;
const EMPTY_SERVICES: ServicesExtra = { eyebrow: "", title: "", description: "", links: [], serviceIds: [] };

function ServicesBlock({ value = EMPTY_SERVICES, services, onChange }: {
  value?: ServicesExtra; services: Service[]; onChange: (value: ServicesExtra) => void;
}) {
  const ids = value.serviceIds;
  const names = new Map(services.map(({ id, name }) => [id, name]));
  const update = (patch: Partial<ServicesExtra>) => onChange({ ...value, ...patch });
  return (
    <>
      <label>眉標<input maxLength={60} value={value.eyebrow} onChange={(e) => update({ eyebrow: e.target.value })} /></label>
      <label>標題<input aria-label="專業服務標題" maxLength={80} value={value.title} onChange={(e) => update({ title: e.target.value })} /></label>
      <label>說明<textarea aria-label="專業服務說明" rows={3} maxLength={400} value={value.description}
        onChange={(e) => update({ description: e.target.value })} /></label>
      <fieldset className="space-y-2">
        <legend>要列出的服務（最多 {MAX_SERVICES} 項）</legend>
        {!ids.length && <p className="text-base-300">沒有指定時，依服務項目頁的順序顯示前 {MAX_SERVICES} 項上架服務。</p>}
        <ol className="space-y-2">
          {ids.map((id, index) => {
            const name = names.get(id) ?? "已下架或不存在的服務";
            return (
              <li key={id} className="flex flex-wrap items-center gap-2 rounded-lg bg-base-50 p-2">
                <span className="mr-auto break-all">{name}</span>
                <MoveButtons name={name} items={ids} index={index} onChange={(serviceIds) => update({ serviceIds })} />
                <Button type="button" size="sm" variant="ghost" aria-label={`移除${name}`}
                  onClick={() => update({ serviceIds: ids.filter((item) => item !== id) })}>移除</Button>
              </li>
            );
          })}
        </ol>
        {services.map(({ id, name }) => (
          <label key={id}>
            <input type="checkbox" checked={ids.includes(id)} disabled={!ids.includes(id) && ids.length >= MAX_SERVICES}
              onChange={(e) => update({ serviceIds: e.target.checked ? [...ids, id] : ids.filter((item) => item !== id) })} />
            <span>{name}</span>
          </label>
        ))}
        {!services.length && <p className="text-base-300">目前沒有公開的服務。</p>}
      </fieldset>
    </>
  );
}

/** 有自己編排的版型：區塊的開關與順序寫入編排，內容沿用共用首頁區塊與版型的補充內容。 */
export function ArrangedHome({
  layout, arrangement, onArrangement, sections, updateSection, extras, onExtras, services, openKey, toggle, ...choices
}: Choices & {
  layout: ArrangedLayout;
  arrangement: LayoutArrangement;
  onArrangement: (arrangement: LayoutArrangement) => void;
  sections: HomeSection[];
  updateSection: (key: HomeSectionKey, patch: Partial<HomeSection>) => void;
  extras: SectionExtras;
  onExtras: (patch: SectionExtras) => void;
  services: Service[];
  openKey: string | null;
  toggle: (key: string, element: HTMLElement | null) => void;
}) {
  const { closedBlocks } = ARRANGEMENT_DECLARATIONS[layout];
  const open = arrangement.blocks.filter(({ key }) => !closedBlocks.includes(key));
  const featured = sections.find((section) => section.key === "featured");
  // 修到一半不收起
  const [linksShown, setLinksShown] = useState(false);
  if (!linksShown && featured && hasInvalidLinks(featured)) setLinksShown(true);

  /** 未開放的區塊不顯示，寫入時留在原位並關閉，移動後移回去能還原順序；編排裡沒有的排在最後。 */
  function write(blocks: LayoutArrangement["blocks"]) {
    const rest = [...blocks];
    const absent = closedBlocks.filter((key) => !arrangement.blocks.some((block) => block.key === key));
    onArrangement({
      ...arrangement,
      blocks: [
        ...arrangement.blocks.map(({ key }) => (closedBlocks.includes(key) ? { key, enabled: false } : rest.shift()!)),
        ...absent.map((key) => ({ key, enabled: false })),
      ],
    });
  }

  function fields(key: LayoutBlockKey): ReactNode {
    if (key === "services") {
      return <ServicesBlock value={extras.services} services={services} onChange={(value) => onExtras({ services: value })} />;
    }
    const section = sections.find((item) => item.key === SHARED[key]);
    if (!section) return null;
    const update = (patch: Partial<HomeSection>) => updateSection(section.key, patch);
    if (key === "content") {
      const required = requiresTitle(section);
      return (
        <>
          <label>標題{required && "（必填）"}
            <input aria-label={`${HOME_SECTION_LABELS[section.key]}標題`} maxLength={80} value={section.title} required={required}
              pattern={required ? ".*\\S.*" : undefined} onChange={(e) => update({ title: e.target.value })} />
          </label>
          <label>說明<textarea rows={3} maxLength={400} value={section.description} onChange={(e) => update({ description: e.target.value })} /></label>
          <Featured backfill posts={choices.posts} ids={section.postIds} extra={() => null} onChange={(postIds) => update({
            postIds, coverOverrides: section.coverOverrides.filter((cover) => postIds.includes(cover.postId)),
          })} />
          {/* 這個版型不用精選的連結；舊內容有錯時仍會擋住發布，列出來讓人修正 */}
          {linksShown && <LinkFields section={section} update={update} />}
          <label>
            <input type="checkbox" checked={arrangement.options.showLatest}
              onChange={(e) => onArrangement({ ...arrangement, options: { ...arrangement.options, showLatest: e.target.checked } })} />
            <span>{LAYOUT_OPTION_LABELS.showLatest}</span>
          </label>
        </>
      );
    }
    const focus = key === "hero" || key === "about" ? key : null;
    return (
      <>
        <SectionFields {...choices} section={section} update={update} />
        {focus && (
          <FocusPicker name={LAYOUT_BLOCK_LABELS[focus]} image={isSiteImage(section.image) ? section.image : undefined}
            focus={extras[focus]?.focus ?? CENTER} onChange={(next) => onExtras({ [focus]: { focus: next } })} />
        )}
      </>
    );
  }

  return (
    <>
      {open.map((block, index) => {
        const name = LAYOUT_BLOCK_LABELS[block.key];
        const id = SHARED[block.key] ?? block.key;
        const expanded = openKey === id;
        return (
          <section key={block.key} data-section={id} aria-label={name} className="scroll-mt-20 space-y-4 admin-card p-5">
            <div className="flex flex-wrap items-center gap-4">
              <h3 className="mr-auto text-lg font-semibold">{name}</h3>
              <label>
                <input type="checkbox" aria-label={"顯示" + name} checked={block.enabled}
                  onChange={(e) => write(open.map((item) => (item.key === block.key ? { ...item, enabled: e.target.checked } : item)))} />
                <span>顯示</span>
              </label>
              <MoveButtons name={name} items={open} index={index} onChange={write} />
              <Button type="button" size="sm" variant="secondary" aria-label={`${expanded ? "收合" : "編輯"}${name}`} aria-expanded={expanded}
                aria-controls={`section-${id}`} onClick={(event) => toggle(id, event.currentTarget.closest("section"))}>
                {expanded ? "收合" : "編輯"}
              </Button>
            </div>
            {/* 收合時仍保留欄位，發布檢查才找得到 */}
            <div id={`section-${id}`} hidden={!expanded} className={expanded ? "space-y-4" : ""}>{fields(block.key)}</div>
          </section>
        );
      })}
    </>
  );
}
