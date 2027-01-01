import { buttonStyles } from "@/components/ui/button-styles";
import { cn } from "@/lib/utils";
import type { Tool } from "@/modules/tools/client";
import { Calculator, Checklist, PromptLibrary } from "./interactive-loaders";

type Props = { tool: Tool; html: string | null; articleClassName?: string };

/** 伺服器元件：互動元件只收到自己需要的欄位。 */
export function ToolBody({ tool, html, articleClassName }: Props) {
  if (tool.kind === "CALCULATOR") return <Calculator calculatorKey={tool.calculatorKey} defaults={tool.content.defaults} />;
  if (tool.kind === "CHECKLIST") return <Checklist items={tool.content.items} />;
  if (tool.kind === "PROMPTS") return <PromptLibrary prompts={tool.content.prompts} />;
  if (tool.kind === "ARTICLE") {
    return html === null ? null : <div className={cn("tool-article", articleClassName)} dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return (
    <div className="tool-panel tool-download">
      <p className="tool-preserve-text">{tool.content.text}</p>
      {/* 公開頁一定有有效連結；預覽的草稿可能還沒有 */}
      {tool.content.url && (
        <a className={buttonStyles()} href={tool.content.url} target="_blank" rel="noopener noreferrer">下載模板</a>
      )}
    </div>
  );
}
