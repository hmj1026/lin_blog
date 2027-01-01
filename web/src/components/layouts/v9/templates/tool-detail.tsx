import type { Route } from "next";
import Link from "next/link";
import type { ToolDetailProps } from "@/components/templates/tool-detail";
import { ToolBodyLoader } from "@/components/tools/tool-body-loader";
import { PageHeader } from "../page-header";

export function V9ToolDetail({ tool, next, html }: ToolDetailProps) {
  return (
    <article data-flush-bottom>
      <PageHeader title={tool.content.name} />
      <div className="v9-section tool-detail">
        <section>
          <h2>解決什麼問題</h2>
          <p className="tool-preserve-text">{tool.content.summary}</p>
        </section>
        <section>
          <h2>什麼時候用</h2>
          <p className="tool-preserve-text">{tool.content.whenToUse}</p>
        </section>
        <section>
          <h2>工具內容</h2>
          <div className={tool.kind === "ARTICLE" ? "v9-art wysiwyg" : undefined}>
            <ToolBodyLoader tool={tool} html={html} />
          </div>
        </section>
        {next && (
          <section>
            <h2>用完之後看什麼</h2>
            <Link className="v9-more" href={next.href as Route}>{next.label}</Link>
          </section>
        )}
        <Link className="v9-more" href="/tools">← 回到全部工具</Link>
      </div>
    </article>
  );
}
