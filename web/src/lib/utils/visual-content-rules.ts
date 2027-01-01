/** 視覺編輯器（一般模式）可保留的格式；編輯器、儲存時的清理與儲存前的警告共用。 */
export const VISUAL_TAGS = [
  "p", "br", "hr", "strong", "em", "u", "s", "h2", "h3", "ul", "ol", "li", "blockquote", "cite", "a", "img", "code", "pre",
];

/** 可設定對齊的標籤，對應編輯器的段落與標題。 */
export const VISUAL_ALIGNABLE_TAGS = ["p", "h2", "h3"];

export const VISUAL_ALIGNMENTS = ["left", "center", "right"];

/** 各標籤可保留的屬性；`style` 只留對齊，`start` 只留整數。 */
export const VISUAL_ATTRIBUTES: Record<string, string[]> = {
  a: ["href", "title", "target", "rel"],
  img: ["src", "alt", "title", "width", "height", "data-mobile-src", "data-mobile-width", "data-mobile-height"],
  ol: ["start"],
  ...Object.fromEntries(VISUAL_ALIGNABLE_TAGS.map((tag) => [tag, ["style"]])),
};

export const VISUAL_SCHEMES = ["http", "https", "data"];
/** 只限連結；圖片不適用。 */
export const VISUAL_LINK_SCHEMES = [...VISUAL_SCHEMES, "mailto", "tel"];

export const LIST_START_PATTERN = /^-?\d+$/;

/** 信箱與電話網址不應有控制字元（例如以換行夾帶其他欄位）。 */
export function hasControlCharacterInContact(href: string) {
  return /\p{Cc}/u.test(href) && /^(?:mailto|tel):/i.test(href.replace(/[\p{Cc} ]/gu, ""));
}
