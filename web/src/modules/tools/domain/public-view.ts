import { calculateAdBudget, calculateAdPerformance, formatInteger, formatRoas } from "./calculators";
import { toolPublishProblems } from "./publish-check";
import { parseToolContent } from "./content";

export function toPublicTool(row: {
  slug: string;
  kind: string;
  calculatorKey: string | null;
  content: unknown;
}) {
  const parsed = parseToolContent(row);
  if (!parsed || toolPublishProblems({ ...parsed, slug: row.slug }).length) return null;
  let preview: { label: string; value: string } | { items: string[] } | null = null;
  if (parsed.kind === "CALCULATOR") {
    if (parsed.calculatorKey === "ad-budget") {
      const result = calculateAdBudget(parsed.content.defaults);
      if (!result.ok) return null;
      preview = { label: "每月廣告費", value: `${formatInteger(result.value.monthlyAdSpend)} 元` };
    } else {
      const result = calculateAdPerformance(parsed.content.defaults);
      if (!result.ok) return null;
      preview = { label: "目前 ROAS", value: formatRoas(result.value.roas) };
    }
  } else if (parsed.kind === "CHECKLIST") {
    preview = { items: parsed.content.items.slice(0, 3).map((item) => item.text) };
  } else if (parsed.kind === "PROMPTS") {
    preview = { items: parsed.content.prompts.slice(0, 3).map((item) => item.title) };
  }
  return { ...parsed, slug: row.slug, preview };
}
export type PublicTool = NonNullable<ReturnType<typeof toPublicTool>>;
