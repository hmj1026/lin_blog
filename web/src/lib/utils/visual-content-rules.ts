/** 視覺編輯器（一般模式）可保留的格式；編輯器、儲存時的清理與儲存前的警告共用。 */
export const VISUAL_TAGS = [
  "p", "br", "hr", "strong", "em", "u", "s", "h2", "h3", "ul", "ol", "li", "blockquote", "cite", "a", "img", "code", "pre",
];

/** 可設定對齊的標籤，對應編輯器的段落與標題。 */
export const VISUAL_ALIGNABLE_TAGS = ["p", "h2", "h3"];

export const VISUAL_ALIGNMENTS = ["left", "center", "right"];
