import { StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import {
  ARRANGEMENT_DECLARATIONS, isSiteLayout, SITE_LAYOUT_REGISTRY, SITE_LAYOUTS, type ArrangedLayout, type LayoutArrangement,
} from "@/modules/site-appearance/client";

export const isArranged = (layout: string): layout is ArrangedLayout => Object.hasOwn(ARRANGEMENT_DECLARATIONS, layout);

export function layoutLabel(layout: string) {
  if (isSiteLayout(layout)) return SITE_LAYOUT_REGISTRY[layout].label;
  return isArranged(layout) ? ARRANGEMENT_DECLARATIONS[layout].label : layout;
}

/** 可選用且會顯示版面圖片的版型名稱：有宣告編排，也已註冊畫面。 */
export const supportedLayoutNames = () => Object.keys(ARRANGEMENT_DECLARATIONS).filter(isSiteLayout).map(layoutLabel);

/** 版型頁籤：改選只寫入草稿。整站預覽用公開內容，只給可發布的人。 */
export function LayoutFields({ selected, published, arrangement, canPreviewSite, onSelect, onPalette }: {
  selected: string;
  published: string;
  /** 選用中版型的編排；沒有自己編排的版型為 undefined。 */
  arrangement?: LayoutArrangement;
  canPreviewSite: boolean;
  onSelect: (layout: string) => void;
  onPalette: (palette: LayoutArrangement["palette"]) => void;
}) {
  const layouts: string[] = SITE_LAYOUTS.includes(selected as never) ? SITE_LAYOUTS : [...SITE_LAYOUTS, selected];
  return (
    <div className="space-y-4">
      <p>改選只改草稿；發布後才對訪客生效。</p>
      <fieldset className="space-y-3">
        <legend className="sr-only">版型</legend>
        {layouts.map((layout) => {
          const label = layoutLabel(layout);
          return (
            <div key={layout} className="space-y-3 admin-card p-4">
              <label>
                <input type="radio" name="site-layout" checked={layout === selected} onChange={() => onSelect(layout)} />
                <span>
                  <span className="font-semibold text-primary">{label}</span>
                  {layout === published && <span className="ml-2"><StatusBadge tone="success">使用中</StatusBadge></span>}
                  {isSiteLayout(layout) && <span className="block text-base-300">{SITE_LAYOUT_REGISTRY[layout].description}</span>}
                </span>
              </label>
              {canPreviewSite && isSiteLayout(layout) && (
                <form method="post" action="/api/preview/layout" target="_blank">
                  <input type="hidden" name="layout" value={layout} />
                  <Button type="submit" size="sm" variant="secondary" aria-label={`預覽「${label}」（開新分頁）`}>以公開內容瀏覽整站</Button>
                </form>
              )}
            </div>
          );
        })}
      </fieldset>
      {canPreviewSite && <p className="text-base-300">整站預覽只有你看得到，不含草稿；瀏覽前台時可由畫面底部結束預覽。</p>}
      {arrangement && isArranged(selected) && (
        <fieldset className="space-y-2 admin-card p-4">
          <legend className="font-semibold">配色組</legend>
          {Object.entries(ARRANGEMENT_DECLARATIONS[selected].palettes).map(([key, label]) => (
            <label key={key}>
              <input type="radio" name="palette" checked={arrangement.palette === key}
                onChange={() => onPalette(key as LayoutArrangement["palette"])} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
