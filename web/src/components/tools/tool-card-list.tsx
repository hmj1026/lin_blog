import Link from "next/link";
import type { PublicTool } from "@/modules/tools/client";
import { toolPath } from "@/lib/utils/url";
import { ToolPreview } from "./tool-preview";
import "./tools.css";

const ACTIONS: Record<PublicTool["kind"], string> = {
  CALCULATOR: "開始試算", CHECKLIST: "開始檢查", PROMPTS: "複製指令", ARTICLE: "打開看看", DOWNLOAD: "打開看看",
};

export function ToolCardList({ tools }: { tools: PublicTool[] }) {
  return (
    <ul className="tool-grid">
      {tools.map((tool) => (
        <li key={tool.slug}>
          <Link className="tool-card" href={toolPath(tool.slug)}>
            <ToolPreview preview={tool.preview} />
            <div className="tool-card-copy">
              <h2>{tool.content.name}</h2>
              <p>{tool.content.summary}</p>
              <span>{ACTIONS[tool.kind]} →</span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
