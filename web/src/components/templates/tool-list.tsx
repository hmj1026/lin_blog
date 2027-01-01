import Link from "next/link";
import type { PublicTool } from "@/modules/tools/client";
import { toolPath } from "@/lib/utils/url";
import { toolAction } from "@/components/tools/tool-action";
import { ToolPreview } from "@/components/tools/tool-preview";
import "@/components/tools/tools.css";

export type ToolListProps = { tools: PublicTool[] };

export function ToolList({ tools }: ToolListProps) {
  return (
    <article className="space-y-14">
      <header className="bg-white/70 dark:bg-[#2a2320]/60">
        <div className="section-shell space-y-4 py-12">
          <h1 className="break-words font-display text-4xl leading-tight text-primary dark:text-amber-100">行銷工具箱</h1>
          <p className="text-lg">把文章裡的方法，變成打開就能用的工具。</p>
        </div>
      </header>
      <section className="section-shell">
        <ul className="tool-grid">
          {tools.map((tool) => (
            <li key={tool.slug}>
              <Link className="tool-card" href={toolPath(tool.slug)}>
                <ToolPreview tool={tool} />
                <div className="tool-card-copy">
                  <h2>{tool.content.name}</h2>
                  <p>{tool.content.summary}</p>
                  <span>{toolAction(tool.kind)} →</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
