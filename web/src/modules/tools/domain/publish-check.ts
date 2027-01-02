import { isSiteImage } from "@/lib/frontend/site-identity";
import { containsPlaceholder, visibleContent } from "@/modules/shared/publishable-content";
import { calculateAdBudget, calculateAdPerformance } from "./calculators";
import { parseToolContent } from "./content";
import { toolSlugError } from "./slug";

export type ToolPublishProblem = { field: string; message: string };
export function toolPublishProblems(input: unknown, slugProblem: string | null = null): ToolPublishProblem[] {
  const problems: ToolPublishProblem[] = [];
  if (!input || typeof input !== "object" || !("slug" in input) || typeof input.slug !== "string") return [{ field: "slug", message: "請輸入代稱" }];
  const slugError = toolSlugError(input.slug) ?? slugProblem;
  if (slugError) problems.push({ field: "slug", message: slugError });
  const parsed = parseToolContent(input);
  if (!parsed) return [...problems, { field: "content", message: "工具內容格式或長度不正確" }];
  const content = parsed.content;
  if (content.ogImage && !isSiteImage(content.ogImage)) problems.push({ field: "ogImage", message: "請輸入有效的站內圖片網址" });
  if (!content.name.trim()) problems.push({ field: "name", message: "請輸入名稱" });
  if (!content.summary.trim()) problems.push({ field: "summary", message: "請輸入解決什麼問題" });
  if (content.next.type === "post" && !content.next.postId) {
    problems.push({ field: "next.postId", message: "請選擇「用完之後看什麼」的文章" });
  }
  function checkText(value: unknown, field: string): void {
    if (typeof value === "string" && containsPlaceholder(value)) problems.push({ field, message: "內容仍含「【待補】」，請先補完內容" });
    else if (Array.isArray(value)) value.forEach((entry, index) => checkText(entry, `${field}.${index}`));
    else if (value && typeof value === "object") Object.entries(value).forEach(([key, entry]) => checkText(entry, field ? `${field}.${key}` : key));
  }
  checkText(content, "");
  if (parsed.kind === "CHECKLIST") {
    if (!parsed.content.items.length) problems.push({ field: "items", message: "請新增清單項目" });
    parsed.content.items.forEach((item, i) => { if (!item.text.trim()) problems.push({ field: `items.${i}.text`, message: `請填寫第 ${i + 1} 項內容` }); });
  } else if (parsed.kind === "PROMPTS") {
    if (!parsed.content.prompts.length) problems.push({ field: "prompts", message: "請新增指令" });
    parsed.content.prompts.forEach((prompt, i) => {
      if (!prompt.title.trim()) problems.push({ field: `prompts.${i}.title`, message: `請填寫第 ${i + 1} 則指令標題` });
      if (!prompt.text.trim()) problems.push({ field: `prompts.${i}.text`, message: `請填寫第 ${i + 1} 則指令內容` });
    });
  } else if (parsed.kind === "ARTICLE") {
    const visible = visibleContent(parsed.content.html);
    if (!visible.text.trim() && !visible.hasImage) problems.push({ field: "html", message: "內容沒有可顯示的文字或圖片" });
    if (containsPlaceholder(visible.text) && !containsPlaceholder(parsed.content.html)) problems.push({ field: "html", message: "內容仍含「【待補】」，請先補完內容" });
  } else if (parsed.kind === "DOWNLOAD") {
    if (!parsed.content.text.trim()) problems.push({ field: "text", message: "請輸入下載說明" });
    if (!URL.canParse(parsed.content.url) || new URL(parsed.content.url).protocol !== "https:") problems.push({ field: "url", message: "請輸入有效的 HTTPS 連結" });
  } else {
    const result = parsed.calculatorKey === "ad-budget" ? calculateAdBudget(parsed.content.defaults) : calculateAdPerformance(parsed.content.defaults);
    if (!result.ok) result.fields.forEach((field) => problems.push({ field: `defaults.${field}`, message: "請輸入有效的預設數字" }));
  }
  return problems;
}
