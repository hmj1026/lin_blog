import {
  hasControlCharacterInContact, LIST_START_PATTERN, VISUAL_ALIGNMENTS, VISUAL_ATTRIBUTES, VISUAL_LINK_SCHEMES, VISUAL_SCHEMES, VISUAL_TAGS,
} from "./visual-content-rules";
import { isImageDimension, isUploadSrc } from "@/lib/media/image-widths";

/** 標籤名稱與其後的屬性；引號內的屬性值可含 `>`。跳脫後的 `&lt;div&gt;` 是文字，不會符合。 */
const TAG_PATTERN = /<([a-z][^\s/>]*)((?:=\s*"[^"]*"|=\s*'[^']*'|[^>])*)/gi;
/** 屬性名稱與值（含引號，可省略）；只從名稱開頭比對，值裡的文字不會被當成屬性。 */
const ATTRIBUTE_PATTERN = /(?<![^\s"'/])([^\s"'=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]*))?/g;
/** 整段樣式只有允許的對齊；其他寫法（含大寫、註解與 `!important`）清理時會移除。 */
const ALIGNMENT_STYLE_PATTERN = new RegExp(`^(?:\\s*text-align\\s*:\\s*(?:${VISUAL_ALIGNMENTS.join("|")})\\s*(?:;|$))+\\s*$`);

/** 圖片編輯器自用的版面屬性，移除後不影響內容；縮放後的寬度另存於 width。 */
const EDITOR_ONLY_ATTRIBUTES = ["containerstyle", "wrapperstyle"];

const allowedTags = new Set(VISUAL_TAGS);

/** 沒有協定的網址是相對路徑；與清理器相同，判斷前忽略空白與控制字元。 */
function hasAllowedScheme(url: string, schemes: string[]) {
  const scheme = /^([a-z][a-z0-9.+-]*):/i.exec(url.replace(/[\p{Cc} ]/gu, ""))?.[1];
  return scheme === undefined || schemes.includes(scheme.toLowerCase());
}

function isStrippedAttribute(tag: string, name: string, value: string) {
  if (tag === "img" && EDITOR_ONLY_ATTRIBUTES.includes(name)) return false;
  if (!VISUAL_ATTRIBUTES[tag]?.includes(name)) return true;
  switch (name) {
    case "data-mobile-src": return !isUploadSrc(value);
    case "data-mobile-width":
    case "data-mobile-height": return !isImageDimension(value);
    case "style": return !ALIGNMENT_STYLE_PATTERN.test(value);
    case "start": return !LIST_START_PATTERN.test(value);
    case "src": return !hasAllowedScheme(value, VISUAL_SCHEMES);
    case "href": return !hasAllowedScheme(value, VISUAL_LINK_SCHEMES) || hasControlCharacterInContact(value);
    default: return false;
  }
}

/** 內容是否含有以一般模式儲存時會被移除的標籤或屬性。只看真正的標籤，不看文字與屬性值。 */
export function detectStrippedRichHtml(html: string): boolean {
  for (const [, rawTag, attributes] of html.matchAll(TAG_PATTERN)) {
    const tag = rawTag.toLowerCase();
    if (!allowedTags.has(tag)) return true;
    for (const [, name, value = ""] of attributes.matchAll(ATTRIBUTE_PATTERN)) {
      if (isStrippedAttribute(tag, name.toLowerCase(), value.replace(/^["']|["']$/g, ""))) return true;
    }
  }
  return false;
}

/** 偵測編輯中的腳本標籤，提醒作者儲存時會移除腳本。 */
export function containsScriptTag(html: string): boolean {
  return /<script(?=[\s/>]|$)/i.test(html);
}
