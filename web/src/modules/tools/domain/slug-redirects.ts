import { toolPath } from "@/lib/utils/url";

export function buildToolSlugRedirects(rows: Array<{ slug: string; tool: { slug: string } }>): Map<string, string> {
  return new Map(rows.map((row) => [row.slug, toolPath(row.tool.slug)]));
}
