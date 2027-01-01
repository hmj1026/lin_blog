import { DomUtils, parseDocument } from "htmlparser2";
import sanitizeHtml from "sanitize-html";
import { isImageDimension, isUploadSrc } from "@/lib/media/image-widths";
import {
  hasControlCharacterInContact, LIST_START_PATTERN, VISUAL_ALIGNABLE_TAGS, VISUAL_ALIGNMENTS, VISUAL_ATTRIBUTES, VISUAL_LINK_SCHEMES,
  VISUAL_SCHEMES, VISUAL_TAGS,
} from "./visual-content-rules";

/*
 * 兩種模式共用的標籤處理，須維持屬性的原有順序：固定頁面發布時逐字比對草稿與重新清理的結果。
 */

/** 協定由 allowedSchemesByTag 限制。 */
const transformLink: sanitizeHtml.Transformer = (tagName, attribs) => {
  const next: sanitizeHtml.Attributes = { ...attribs, rel: "noopener noreferrer" };
  if (next.href && hasControlCharacterInContact(next.href)) delete next.href;
  return { tagName, attribs: next };
};

const transformOrderedList: sanitizeHtml.Transformer = (tagName, attribs) => {
  const next = { ...attribs };
  if (!LIST_START_PATTERN.test(next.start)) delete next.start;
  return { tagName, attribs: next };
};

/** 手機版只接受本站上傳檔；沒有合法網址時，尺寸一併移除。圖片本身保留。 */
const transformImage: sanitizeHtml.Transformer = (tagName, attribs) => {
  const next = { ...attribs };
  const mobile = isUploadSrc(next["data-mobile-src"] ?? "");
  if (!mobile) delete next["data-mobile-src"];
  for (const name of ["data-mobile-width", "data-mobile-height"]) {
    if (!mobile || !isImageDimension(next[name])) delete next[name];
  }
  return { tagName, attribs: next };
};

/** 為每個可對齊的標籤產生相同的設定。 */
const forAlignableTags = <T>(value: T) => Object.fromEntries(VISUAL_ALIGNABLE_TAGS.map((tag) => [tag, value]));
const ALIGNMENT_VALUE = new RegExp(`^(?:${VISUAL_ALIGNMENTS.join("|")})$`);

/** 一般模式；樣式只留下段落與標題的對齊，其他宣告由 allowedStyles 移除。 */
export function sanitizePostHtml(html: string) {
  return sanitizeHtml(html, {
    allowedTags: VISUAL_TAGS,
    allowedAttributes: VISUAL_ATTRIBUTES,
    allowedStyles: forAlignableTags({ "text-align": [ALIGNMENT_VALUE] }),
    allowedSchemes: VISUAL_SCHEMES,
    allowedSchemesByTag: { a: VISUAL_LINK_SCHEMES },
    allowedSchemesAppliedToAttributes: ["href", "src"],
    allowProtocolRelative: true,
    transformTags: {
      a: transformLink,
      ol: transformOrderedList,
      img: transformImage,
      // allowedStyles 只比對值，會保留 !important；含驚嘆號的樣式整段捨棄
      ...forAlignableTags((tagName: string, { style, ...attribs }: sanitizeHtml.Attributes) => ({
        tagName, attribs: style && !style.includes("!") ? { ...attribs, style } : attribs,
      })),
    },
  });
}

/**
 * 移除常見的危險 CSS 構造（expression()/-moz-binding/behavior/@import/url(javascript:)）。
 * 注意：此為輕量正則的「縱深防禦」層，並非唯一防線 —— 可被 CSS 註解/跳脫等手法規避；
 * 原始 HTML 文章的真正安全邊界是渲染時的 iframe sandbox（無 allow-same-origin，內容為 null origin）。
 * 且 expression()/behavior/-moz-binding 於現代瀏覽器早已失效，此處僅作額外硬化。
 */
export function stripDangerousCss(cssText: string): string {
  if (!cssText) return cssText;
  // 移除的內容一律換成空白：直接刪除會把前後文字接成新的構造（例如結束標籤）。
  // 順序不可調動：前面的步驟可能產生後面規則會匹配的空白，反過來排就要清理兩次才穩定
  return cssText
    // 移除 @import（封鎖本地與遠端匯入）
    .replace(/@import[^;]*;?/gi, " ")
    // 移除 url() 內的 javascript:/vbscript:；兩段空白之間須隔著引號，否則會平方回溯
    .replace(/url\(\s*(?:['"]\s*)?(?:javascript|vbscript):[^)]*(?:\)|$)/gi, "url()")
    // 移除 -moz-binding（XBL 綁定可執行腳本）
    .replace(/-moz-binding\s*:[^;}]*/gi, " ")
    // 移除 behavior:（含 -ms- 前綴；IE htc 行為）；以屬性名邊界錨定（含 } 收尾），避免誤刪 scroll-behavior
    .replace(/(^|[;{}\s])((?:-\w+-)?behavior)\s*:[^;}]*/gi, "$1 ")
    // 移除 CSS expression()（IE 遺留的可執行 CSS）
    .replace(/expression\s*\(/gi, "/*blocked*/(");
}

/**
 * 清理 `<style>` 內文。只能用在 sanitize-html 的輸出：其中只有這裡未跳脫。
 *
 * 邊界由解析器決定，不以字串比對；清理後的內文不含 `</`，因此無法提早結束元素。
 */
function hardenStyleElements(html: string): string {
  const document = parseDocument(html, { withStartIndices: true, withEndIndices: true });
  let result = "";
  let copiedTo = 0;
  for (const style of DomUtils.getElementsByTagName("style", document)) {
    if (!style.firstChild) continue;
    const start = style.firstChild.startIndex!;
    const end = style.lastChild!.endIndex! + 1;
    result += html.slice(copiedTo, start) + stripDangerousCss(html.slice(start, end)).replace(/<\//g, "<\\/");
    copiedTo = end;
  }
  return result + html.slice(copiedTo);
}

export function sanitizeRawPostHtml(html: string): string {
  const sanitized = sanitizeHtml(html, {
    allowedTags: [
      "p", "br", "hr", "strong", "em", "u", "s", "b", "i", "sub", "sup", "mark", "small",
      "h1", "h2", "h3", "h4", "h5", "h6",
      "ul", "ol", "li", "dl", "dt", "dd",
      "blockquote", "cite", "q",
      "a", "img", "figure", "figcaption",
      "code", "pre",
      "div", "span", "section", "article", "header", "footer", "aside", "main", "nav",
      "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "colgroup", "col",
      "style",
    ],
    // 明確屬性白名單：不含任何 on* 事件屬性
    allowedAttributes: {
      "*": ["class", "style", "id", "align", "title", "data-*"],
      a: ["href", "name", "target", "rel", "title", "class", "style", "id"],
      img: ["src", "alt", "title", "width", "height", "class", "style", "id"],
      ol: ["start"],
      td: ["colspan", "rowspan", "align", "valign", "class", "style", "id"],
      th: ["colspan", "rowspan", "align", "valign", "scope", "class", "style", "id"],
      col: ["span", "class", "style"],
      colgroup: ["span", "class", "style"],
    },
    // data: 僅允許用於 img（避免 data: 被用於 a/其他標籤導向）
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { a: ["http", "https", "mailto", "tel"], img: ["http", "https", "data"] },
    allowedSchemesAppliedToAttributes: ["href", "src"],
    allowProtocolRelative: true,
    // 不允許的元素中，這些要連同整棵子樹丟棄：內容是原始文字或另一套解析規則。
    // style 不列入，才能保留樣式內文。
    nonTextTags: ["script", "textarea", "option", "noscript", "xmp", "svg", "math", "title", "noembed", "noframes", "plaintext", "iframe"],
    // 明確承認允許 <style>（其 CSS 由 hardenStyleElements 過濾；iframe 的 sandbox 與 CSP 為第二道防線）
    allowVulnerableTags: true,
    // 不重組 style 屬性：含註解時會被寫成無效宣告
    parseStyleAttributes: false,
    transformTags: {
      a: transformLink,
      ol: transformOrderedList,
      img: transformImage,
      // 清理解析後的屬性值，跳脫交給函式庫
      "*": (tagName, attribs) => ({
        tagName,
        attribs: attribs.style ? { ...attribs, style: stripDangerousCss(attribs.style) } : attribs,
      }),
    },
  });
  return hardenStyleElements(sanitized);
}

