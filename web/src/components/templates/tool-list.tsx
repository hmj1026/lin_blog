import { ToolCardList } from "@/components/tools/tool-card-list";
import type { PublicTool } from "@/modules/tools/client";

export type ToolListProps = {
  tools: PublicTool[];
  /** 共用範本不顯示版面圖片。 */
  headerImage?: import("@/modules/site-appearance/client").Placement;
};

export function ToolList({ tools }: ToolListProps) {
  return (
    <article>
      <header className="bg-white/70 dark:bg-base-100">
        <div className="section-shell space-y-4 py-12">
          <h1 className="break-words font-display text-4xl leading-tight text-primary dark:text-amber-100">行銷工具箱</h1>
          <p className="text-lg">把文章裡的方法，變成打開就能用的工具。</p>
        </div>
      </header>
      <section className="section-shell">
        <div className="tool-page">
          <ToolCardList tools={tools} />
        </div>
      </section>
    </article>
  );
}
