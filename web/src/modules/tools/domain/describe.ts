import { calculatorDefinitions } from "./calculators";

const fields = Object.values(calculatorDefinitions).flatMap((definition) => definition.fields);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const display = (value: unknown) => value == null || value === "" ? "（空白）" : String(value);

export function describeToolContent(value: unknown): string {
  const content = record(value);
  const lines: string[] = [];
  const add = (label: string, value: unknown) => lines.push(`${label}：${display(value)}`);
  for (const [key, label] of Object.entries({ name: "名稱", summary: "解決什麼問題", whenToUse: "使用時機", seoTitle: "搜尋標題", seoDescription: "搜尋描述", ogImage: "分享圖片", html: "圖文內容", text: "下載說明", url: "下載連結" })) {
    if (key in content) add(label, content[key]);
  }
  if ("next" in content) {
    const next = record(content.next);
    add("下一步", next.type === "services" ? "服務項目" : next.type === "post" ? `文章：${display(next.postId)}` : "無");
  }
  if (Array.isArray(content.items)) content.items.forEach((entry, index) => {
    const item = record(entry);
    add(`清單第 ${index + 1} 項`, `${display(item.text)}（${item.important ? "重要" : "一般"}）`);
  });
  if (Array.isArray(content.prompts)) content.prompts.forEach((entry, index) => {
    const prompt = record(entry);
    add(`指令第 ${index + 1} 則標題`, prompt.title);
    add(`指令第 ${index + 1} 則使用時機`, prompt.when);
    add(`指令第 ${index + 1} 則內容`, prompt.text);
  });
  if ("defaults" in content) {
    const defaults = record(content.defaults);
    for (const field of fields) if (field.key in defaults) add(`預設${field.label}`, defaults[field.key]);
  }
  return lines.join("\n") || "（空白）";
}
