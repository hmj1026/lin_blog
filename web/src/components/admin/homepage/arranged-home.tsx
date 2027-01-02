import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { isSiteImage } from "@/lib/frontend/site-identity";
import {
  HOME_SECTION_LABELS, LAYOUT_BLOCK_LABELS, LAYOUT_OPTION_LABELS, requiresTitle,
  type ArrangedLayout, type HomeSection, type HomeSectionKey, type LayoutArrangement, type LayoutBlockKey, type SectionExtras,
} from "@/modules/site-appearance/client";
import { CENTER, FocusPicker } from "./focus-picker";
import { MoveButtons } from "./move-buttons";
import { PickedList } from "./picked-list";
import type { Service } from "./placement-fields";
import { hasInvalidLinks, LinkFields, SectionFields, type Choices } from "./section-fields";
import { Featured } from "./selection";

const MAX_SERVICES = 5;
const MAX_TOOLS = 3;

/** 沿用共用首頁區塊內容的版型區塊。 */
const SHARED: Partial<Record<LayoutBlockKey, HomeSectionKey>> = {
  hero: "hero", content: "featured", cases: "cases", about: "about", life: "life",
};

type ServicesExtra = NonNullable<SectionExtras["services"]>;
type ToolsExtra = NonNullable<SectionExtras["tools"]>;
const EMPTY_SERVICES: ServicesExtra = { eyebrow: "", title: "", description: "", links: [], serviceIds: [] };
const EMPTY_TOOLS: ToolsExtra = { eyebrow: "", title: "", description: "", links: [], toolIds: [] };

export type ToolChoice = { id: string; name: string; published: boolean };

/** 版型補充內容的區塊文字；`label` 用來區分各區塊的同名欄位。 */
function ExtraCopy<V extends { eyebrow: string; title: string; description: string }>({ label, value, required, onChange }: {
  label: string; value: V; required: boolean; onChange: (value: V) => void;
}) {
  return (
    <>
      <label>眉標<input maxLength={60} value={value.eyebrow} onChange={(e) => onChange({ ...value, eyebrow: e.target.value })} /></label>
      <label>標題{required && "（必填）"}<input aria-label={`${label}標題`} maxLength={80} value={value.title} required={required}
        pattern={required ? ".*\\S.*" : undefined} aria-invalid={required && !value.title.trim()}
        onChange={(e) => onChange({ ...value, title: e.target.value })} /></label>
      <label>說明<textarea aria-label={`${label}說明`} rows={3} maxLength={400} value={value.description}
        onChange={(e) => onChange({ ...value, description: e.target.value })} /></label>
    </>
  );
}

function ServicesBlock({ value = EMPTY_SERVICES, services, required, onChange }: {
  value?: ServicesExtra; services: Service[]; required: boolean; onChange: (value: ServicesExtra) => void;
}) {
  return (
    <>
      <ExtraCopy label={LAYOUT_BLOCK_LABELS.services} value={value} required={required} onChange={onChange} />
      <PickedList legend="要列出的服務" ids={value.serviceIds} max={MAX_SERVICES}
        choices={services.map(({ id, name }) => ({ id, name, open: true }))}
        emptyHint={`沒有指定時，依服務項目頁的順序顯示前 ${MAX_SERVICES} 項上架服務。`}
        missingName="已下架或不存在的服務" noneText="目前沒有公開的服務。"
        onChange={(serviceIds) => onChange({ ...value, serviceIds })} />
    </>
  );
}

function ToolsBlock({ value = EMPTY_TOOLS, tools, required, onChange }: {
  value?: ToolsExtra; tools: ToolChoice[]; required: boolean; onChange: (value: ToolsExtra) => void;
}) {
  return (
    <>
      <ExtraCopy label={LAYOUT_BLOCK_LABELS.tools} value={value} required={required} onChange={onChange} />
      <PickedList legend="要列出的工具" ids={value.toolIds} max={MAX_TOOLS}
        choices={tools.map(({ id, name, published }) => ({ id, name: published ? name : `${name}（已下架）`, open: published }))}
        emptyHint={`沒有指定時，顯示最新上架的 ${MAX_TOOLS} 個工具。下架或刪除的工具不會顯示，也不補其他工具。`}
        missingName="已刪除或不存在的工具" noneText="目前沒有上架的工具。"
        onChange={(toolIds) => onChange({ ...value, toolIds })} />
    </>
  );
}

/** 有自己編排的版型：區塊的開關與順序寫入編排，內容沿用共用首頁區塊與版型的補充內容。 */
export function ArrangedHome({
  arrangement, onArrangement, sections, updateSection, extras, onExtras, services, tools, openKey, toggle, ...choices
}: Choices & {
  layout: ArrangedLayout;
  arrangement: LayoutArrangement;
  onArrangement: (arrangement: LayoutArrangement) => void;
  sections: HomeSection[];
  updateSection: (key: HomeSectionKey, patch: Partial<HomeSection>) => void;
  extras: SectionExtras;
  onExtras: (patch: SectionExtras) => void;
  services: Service[];
  tools: ToolChoice[];
  openKey: string | null;
  toggle: (key: string, element: HTMLElement | null) => void;
}) {
  const { blocks } = arrangement;
  const featured = sections.find((section) => section.key === "featured");
  // 修到一半不收起
  const [linksShown, setLinksShown] = useState(false);
  if (!linksShown && featured && hasInvalidLinks(featured)) setLinksShown(true);

  const write = (next: LayoutArrangement["blocks"]) => onArrangement({ ...arrangement, blocks: next });

  function fields(key: LayoutBlockKey, required: boolean): ReactNode {
    if (key === "services") {
      return <ServicesBlock value={extras.services} services={services} required={required} onChange={(value) => onExtras({ services: value })} />;
    }
    if (key === "tools") return <ToolsBlock value={extras.tools} tools={tools} required={required} onChange={(value) => onExtras({ tools: value })} />;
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
      {blocks.map((block, index) => {
        const name = LAYOUT_BLOCK_LABELS[block.key];
        const id = SHARED[block.key] ?? block.key;
        const expanded = openKey === id;
        return (
          <section key={block.key} data-section={id} aria-label={name} className="scroll-mt-20 space-y-4 admin-card p-5">
            <div className="flex flex-wrap items-center gap-4">
              <h3 className="mr-auto text-lg font-semibold">{name}</h3>
              <label>
                <input type="checkbox" aria-label={"顯示" + name} checked={block.enabled}
                  onChange={(e) => write(blocks.map((item) => (item.key === block.key ? { ...item, enabled: e.target.checked } : item)))} />
                <span>顯示</span>
              </label>
              <MoveButtons name={name} items={blocks} index={index} onChange={write} />
              <Button type="button" size="sm" variant="secondary" aria-label={`${expanded ? "收合" : "編輯"}${name}`} aria-expanded={expanded}
                aria-controls={`section-${id}`} onClick={(event) => toggle(id, event.currentTarget.closest("section"))}>
                {expanded ? "收合" : "編輯"}
              </Button>
            </div>
            {/* 收合時仍保留欄位，發布檢查才找得到 */}
            <div id={`section-${id}`} hidden={!expanded} className={expanded ? "space-y-4" : ""}>{fields(block.key, block.enabled)}</div>
          </section>
        );
      })}
    </>
  );
}
