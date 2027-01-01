import { Parser } from "htmlparser2";

export const containsPlaceholder = (value: string): boolean => value.includes("【待補】");

/** 逐段解析並解碼實體，跨行內標籤保留連續文字，略過註解與非顯示區塊。 */
export function visibleContent(html: string) {
  const chunks: string[] = [];
  let hidden = false;
  let hasImage = false;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === "style" || name === "script") hidden = true;
      if (!hidden && name === "img" && attrs.src?.trim()) hasImage = true;
    },
    onclosetag(name) {
      if (name === "style" || name === "script") hidden = false;
    },
    ontext(text) {
      if (!hidden) chunks.push(text);
    },
  });
  parser.end(html);
  return { text: chunks.join("").replace(/[\u200B-\u200D\u2060\uFEFF]/g, ""), hasImage };
}

