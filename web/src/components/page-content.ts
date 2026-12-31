import type { RenderedContent } from "@/components/templates/types";
import { prepareForRender } from "@/lib/content-pipeline";

/** 內文處理的唯一出口：依顯示方式分出已消毒與未消毒的欄位。 */
export function renderContent(...input: Parameters<typeof prepareForRender>): RenderedContent {
  const { html, tocItems, strategy } = prepareForRender(...input);
  return strategy === "iframe" ? { strategy, tocItems, rawHtml: html } : { strategy, tocItems, html };
}

/** 固定頁面（關於我、合作邀約）的內文處理；公開頁與草稿預覽共用。 */
export function renderPageContent({ content, allowRawHtml, portrait }: {
  content?: string | null;
  allowRawHtml: boolean;
  portrait?: string | null;
}) {
  return renderContent(content ?? "", allowRawHtml, {
    lazyFirstImage: Boolean(portrait),
    sizes: "(min-width: 1152px) 1008px, calc(100vw - 48px)",
  });
}
