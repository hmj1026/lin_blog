import { visibleContent } from "@/modules/shared/publishable-content";
import { calculatorDefinitions } from "./calculators";

const fields = Object.values(calculatorDefinitions).flatMap((definition) => definition.fields);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const display = (value: unknown) => value == null || value === "" ? "（空白）" : String(value);

export function describeToolContent(value: unknown, names: ReadonlyMap<string, string> = new Map()): string {
  const content = record(value);
  const lines: string[] = [];
  const add = (label: string, value: unknown) => lines.push(`${label}：${display(value)}`);
  for (const [key, label] of Object.entries({ name: "名稱", summary: "解決什麼問題", whenToUse: "使用時機", seoTitle: "搜尋標題", seoDescription: "搜尋描述", ogImage: "分享圖片", html: "圖文內容", text: "下載說明", url: "下載連結" })) {
    if (key in content) add(label, content[key]);
  }
  if ("next" in content) {
    const next = record(content.next);
    const title = next.postId ? names.get(String(next.postId)) ?? "已刪除的文章" : "（尚未選擇）";
    add("下一步", next.type === "services" ? "服務項目" : next.type === "post" ? `文章：${title}` : "無");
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

/** 工具內容裡的名稱；內容格式不明時用固定稱呼。 */
export const toolName = (content: unknown): string => String(record(content).name || "未命名工具");

/** 草稿中要覆蓋到工具資料上的欄位；格式不明的部分沿用原值。 */
export function draftFields(draft: unknown): { slug?: string; content?: object } {
  const { slug, content } = record(draft);
  return {
    ...(typeof slug === "string" ? { slug } : {}),
    ...(content && typeof content === "object" ? { content } : {}),
  };
}

/** 後台列表用的一行內容摘要。 */
export function summarizeToolContent(kind: string, value: unknown): string {
  const content = record(value);
  const count = (list: unknown) => Array.isArray(list) ? list.length : 0;
  switch (kind) {
    case "CHECKLIST":
      return `${count(content.items)} 個項目`;
    case "PROMPTS":
      return `${count(content.prompts)} 組指令`;
    case "ARTICLE": {
      const { text, hasImage } = visibleContent(String(content.html ?? ""));
      const line = [...text.replace(/\s+/g, " ").trim()];
      if (line.length) return line.length > 40 ? `${line.slice(0, 40).join("")}…` : line.join("");
      return hasImage ? "只有圖片" : "尚無內容";
    }
    case "DOWNLOAD":
      return content.url ? describeToolContent({ url: content.url }) : "尚未設定下載連結";
    case "CALCULATOR": {
      const filled = Object.values(record(content.defaults)).filter((entry) => entry !== "" && entry != null).length;
      return filled ? `預設數字 ${filled} 項` : "尚無預設數字";
    }
    default:
      return "未知類型";
  }
}
