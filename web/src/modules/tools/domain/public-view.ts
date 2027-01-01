import { visibleContent } from "@/modules/shared/publishable-content";
import { calculateAdBudget, calculateAdPerformance, formatInteger, formatRoas } from "./calculators";
import { parseToolContent } from "./content";
import { toolPublishProblems } from "./publish-check";

export type ToolPreviewData =
  | { label: string; value: string; unit: string; rows: Array<{ label: string; value: string }> }
  | { items: string[] }
  | { lines: string[] };

const PREVIEW_LINES = 4;

const firstLines = (parts: string[]) => parts.map((part) => part.trim()).filter(Boolean).slice(0, PREVIEW_LINES);

/** 以區塊結尾分段，行內標籤不打斷文字。 */
const htmlLines = (html: string) =>
  firstLines(html.split(/<\/(?:p|h[1-6]|li|figcaption|blockquote|pre|td)>|<br\s*\/?>/i).map((part) => visibleContent(part).text));

export function toPublicTool(row: {
  slug: string;
  kind: string;
  calculatorKey: string | null;
  content: unknown;
}) {
  const parsed = parseToolContent(row);
  if (!parsed || toolPublishProblems({ ...parsed, slug: row.slug }).length) return null;
  let preview: ToolPreviewData;
  if (parsed.kind === "CALCULATOR") {
    if (parsed.calculatorKey === "ad-budget") {
      const result = calculateAdBudget(parsed.content.defaults);
      if (!result.ok) return null;
      preview = {
        label: "預估每月廣告費", value: formatInteger(result.value.monthlyAdSpend), unit: "元",
        rows: [
          { label: "需要的點擊", value: `${formatInteger(result.value.clicks)} 次` },
          { label: "需要的詢問", value: `${formatInteger(result.value.inquiries)} 筆` },
        ],
      };
    } else {
      const result = calculateAdPerformance(parsed.content.defaults);
      if (!result.ok) return null;
      preview = {
        label: "扣掉廣告費後的毛利", value: formatInteger(result.value.grossProfitAfterAdSpend), unit: "元",
        rows: [
          { label: "目前 ROAS", value: formatRoas(result.value.roas) },
          { label: "損益兩平 ROAS", value: formatRoas(result.value.breakEvenRoas) },
        ],
      };
    }
  } else if (parsed.kind === "CHECKLIST") {
    preview = { items: parsed.content.items.slice(0, PREVIEW_LINES).map((item) => item.text) };
  } else if (parsed.kind === "PROMPTS") {
    preview = { lines: firstLines(parsed.content.prompts.map((item) => item.title)) };
  } else if (parsed.kind === "ARTICLE") {
    preview = { lines: htmlLines(parsed.content.html) };
  } else {
    preview = { lines: firstLines(parsed.content.text.split("\n")) };
  }
  return { ...parsed, slug: row.slug, preview };
}
export type PublicTool = NonNullable<ReturnType<typeof toPublicTool>>;
