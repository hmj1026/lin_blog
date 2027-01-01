import type { PublicTool } from "@/modules/tools/client";
import { Calculator } from "./calculator";
import { Checklist } from "./checklist";
import { PromptLibrary } from "./prompt-library";
import "./tools.css";

export function ToolBody({ tool, html }: { tool: PublicTool; html: string | null }) {
  if (tool.kind === "CALCULATOR") return <Calculator tool={tool} />;
  if (tool.kind === "CHECKLIST") return <Checklist items={tool.content.items} />;
  if (tool.kind === "PROMPTS") return <PromptLibrary prompts={tool.content.prompts} />;
  if (tool.kind === "ARTICLE") {
    return html === null ? null : (
      <div className="tool-article">
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    );
  }
  return (
    <div className="tool-download">
      <p className="tool-preserve-text">{tool.content.text}</p>
      <a href={tool.content.url} target="_blank" rel="noopener noreferrer">下載模板</a>
    </div>
  );
}
