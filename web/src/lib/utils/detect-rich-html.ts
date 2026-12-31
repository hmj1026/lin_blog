import { VISUAL_ALIGNABLE_TAGS, VISUAL_ALIGNMENTS, VISUAL_TAGS } from "./visual-content-rules";

/** 標籤名稱與其後的屬性；引號內的屬性值可含 `>`。跳脫後的 `&lt;div&gt;` 是文字，不會符合。 */
const TAG_PATTERN = /<([a-z][^\s/>]*)((?:=\s*"[^"]*"|=\s*'[^']*'|[^>])*)/gi;
/** 屬性名稱與值（含引號）；只從名稱開頭比對，值裡的文字不會被當成屬性。 */
const ATTRIBUTE_PATTERN = /(?<![^\s"'/])([^\s"'=/>]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/g;
/** 整段樣式只有允許的對齊；其他寫法（含大寫、註解與 `!important`）清理時會移除。 */
const ALIGNMENT_STYLE_PATTERN = new RegExp(`^(?:\\s*text-align\\s*:\\s*(?:${VISUAL_ALIGNMENTS.join("|")})\\s*(?:;|$))+\\s*$`);

const allowedTags = new Set(VISUAL_TAGS);
const alignableTags = new Set(VISUAL_ALIGNABLE_TAGS);

function isStrippedAttribute(tag: string, name: string, value: string) {
  if (name === "id" || name === "class") return true;
  return name === "style" && !(alignableTags.has(tag) && ALIGNMENT_STYLE_PATTERN.test(value.replace(/^["']|["']$/g, "")));
}

/** 內容是否含有以一般模式儲存時會被移除的標籤、樣式或 id、class 屬性。只看真正的標籤，不看文字與屬性值。 */
export function detectStrippedRichHtml(html: string): boolean {
  for (const [, rawTag, attributes] of html.matchAll(TAG_PATTERN)) {
    const tag = rawTag.toLowerCase();
    if (!allowedTags.has(tag)) return true;
    for (const [, name, value] of attributes.matchAll(ATTRIBUTE_PATTERN)) {
      if (isStrippedAttribute(tag, name.toLowerCase(), value)) return true;
    }
  }
  return false;
}

/** 偵測編輯中的腳本標籤，提醒作者儲存時會移除腳本。 */
export function containsScriptTag(html: string): boolean {
  return /<script(?=[\s/>]|$)/i.test(html);
}
