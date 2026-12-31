/** 標籤名稱與其後的屬性；引號內的屬性值可含 `>`。跳脫後的 `&lt;div&gt;` 是文字，不會符合。 */
const TAG_PATTERN = /<([a-z][^\s/>]*)((?:=\s*"[^"]*"|=\s*'[^']*'|[^>])*)/gi;
const QUOTED_VALUE_PATTERN = /=\s*(?:"[^"]*"|'[^']*')/g;
/** 嚴格規則不保留任何標籤的這些屬性。 */
const STRIPPED_ATTRIBUTE_PATTERN = /\s(?:style|id|class)\s*=/i;
/** 嚴格規則會移除的區塊與樣式標籤；標題只保留 h2、h3。 */
const STRIPPED_TAGS = new Set([
  "div", "section", "article", "header", "footer", "aside", "main", "nav",
  "table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption", "figure", "figcaption", "dl", "dt", "dd",
  "h1", "h4", "h5", "h6", "style",
]);

/** 內容是否含有以一般模式儲存時會被移除的區塊標籤、樣式或 id、class 屬性。只看真正的標籤，不看文字與屬性值。 */
export function detectStrippedRichHtml(html: string): boolean {
  for (const [, name, attributes] of html.matchAll(TAG_PATTERN)) {
    if (STRIPPED_TAGS.has(name.toLowerCase())) return true;
    // 屬性值換成空白，值裡的文字才不會被當成屬性
    if (STRIPPED_ATTRIBUTE_PATTERN.test(attributes.replace(QUOTED_VALUE_PATTERN, "= "))) return true;
  }
  return false;
}

/** 偵測編輯中的腳本標籤，提醒作者儲存時會移除腳本。 */
export function containsScriptTag(html: string): boolean {
  return /<script(?=[\s/>]|$)/i.test(html);
}
