import type { ToolDetailProps } from "@/components/templates/tool-detail";
import { ToolPageContent } from "@/components/tools/tool-page-content";
import { PageHeader } from "../page-header";

export function V9ToolDetail(props: ToolDetailProps) {
  return (
    <article data-flush-bottom>
      <PageHeader title={props.tool.content.name} description={props.tool.content.summary} />
      <div className="tool-page">
        <ToolPageContent {...props} articleClassName="v9-art wysiwyg" />
      </div>
    </article>
  );
}
