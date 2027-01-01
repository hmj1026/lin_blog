import type { Route } from "next";
import Link from "next/link";
import { ToolBodyLoader } from "@/components/tools/tool-body-loader";
import type { PublicTool } from "@/modules/tools/client";

export type ToolDetailProps = {
  tool: PublicTool;
  next: { href: string; label: string } | null;
  html: string | null;
};

export function ToolDetail({ tool, next, html }: ToolDetailProps) {
  return (
    <article className="section-shell tool-detail py-12">
      <h1 className="break-words font-display text-4xl text-primary dark:text-amber-100">{tool.content.name}</h1>
      <section>
        <h2>解決什麼問題</h2>
        <p style={{ whiteSpace: "pre-line" }}>{tool.content.summary}</p>
      </section>
      <section>
        <h2>什麼時候用</h2>
        <p style={{ whiteSpace: "pre-line" }}>{tool.content.whenToUse}</p>
      </section>
      <section>
        <h2>工具內容</h2>
        <div className={tool.kind === "ARTICLE" ? "wysiwyg rounded-3xl border border-line bg-white p-8 shadow-card dark:bg-base-100" : undefined}>
          <ToolBodyLoader tool={tool} html={html} />
        </div>
      </section>
      {next && (
        <section>
          <h2>用完之後看什麼</h2>
          <Link href={next.href as Route}>{next.label}</Link>
        </section>
      )}
      <Link className="tool-back-link" href="/tools">回到全部工具</Link>
    </article>
  );
}

