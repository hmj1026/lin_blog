import type { Route } from "next";
import Link from "next/link";
import type { PublicTool } from "@/modules/tools/client";
import { ToolBody } from "./tool-body";
import "./tools.css";

export type ToolPageContentProps = {
  tool: PublicTool;
  next: { href: string; label: string } | null;
  html: string | null;
};

/** 頁首以下的內容，四套版型共用；版型只決定頁首與內文樣式。 */
export function ToolPageContent({ tool, next, html, articleClassName }: ToolPageContentProps & { articleClassName?: string }) {
  return (
    <>
      {tool.content.whenToUse.trim() && (
        <p className="tool-when tool-preserve-text"><strong>什麼時候用：</strong>{tool.content.whenToUse}</p>
      )}
      {/* 畫面上不需要標題；保留給螢幕閱讀器，標題層級才不會從名稱直接跳到頁尾 */}
      <h2 className="sr-only">使用工具</h2>
      <ToolBody tool={tool} html={html} articleClassName={articleClassName} />
      {next && (
        <p className="tool-next"><strong>下一步：</strong><Link href={next.href as Route}>{next.label}</Link></p>
      )}
      <p><Link className="tool-back-link" href="/tools">← 全部工具</Link></p>
    </>
  );
}
