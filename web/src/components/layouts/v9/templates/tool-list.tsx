import Link from "next/link";
import { toolAction } from "@/components/tools/tool-action";
import { ToolPreview } from "@/components/tools/tool-preview";
import type { ToolListProps } from "@/components/templates/tool-list";
import { toolPath } from "@/lib/utils/url";
import { PageHeader } from "../page-header";

export function V9ToolList({ tools }: ToolListProps) {
  return (
    <article data-flush-bottom>
      <PageHeader title="行銷工具箱" description="把文章裡的方法，變成打開就能用的工具。" />
      <div className="v9-section">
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
      </div>
    </article>
  );
}
