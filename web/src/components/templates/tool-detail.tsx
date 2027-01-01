import { ToolPageContent, type ToolPageContentProps } from "@/components/tools/tool-page-content";

export type ToolDetailProps = ToolPageContentProps;

export function ToolDetail(props: ToolDetailProps) {
  const { name, summary } = props.tool.content;
  return (
    <article className="section-shell">
      <div className="tool-page">
        <header className="tool-page-head">
          <h1 className="break-words font-display text-4xl leading-tight text-primary dark:text-amber-100">{name}</h1>
          <p className="tool-preserve-text text-lg">{summary}</p>
        </header>
        <ToolPageContent {...props} articleClassName="wysiwyg" />
      </div>
    </article>
  );
}
