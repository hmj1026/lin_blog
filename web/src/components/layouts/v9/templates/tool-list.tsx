import type { ToolListProps } from "@/components/templates/tool-list";
import { ToolCardList } from "@/components/tools/tool-card-list";
import { PageHeader } from "../page-header";

export function V9ToolList({ tools, headerImage }: ToolListProps) {
  return (
    <article data-flush-bottom>
      <PageHeader title="行銷工具箱" description="把文章裡的方法，變成打開就能用的工具。" placement="tools-header" image={headerImage} />
      <div className="tool-page">
        <ToolCardList tools={tools} />
      </div>
    </article>
  );
}
