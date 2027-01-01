import { Parser } from "htmlparser2";
import { readMobileImage, type MobileImage } from "@/lib/media/image-widths";

/** 本檔不依賴資料庫，後台預覽與伺服器共用同一套順序。 */

/** `mobile` 只有封面取自帶手機版的內文圖時才有。 */
export type CaseCover = { image: string; alt: string; mobile?: MobileImage };

/** 解碼後的網址只接受站內絕對路徑與 http(s)。 */
function isReadableImage(url: string) {
  if (/[\\\s]/.test(url)) return false;
  if (url.startsWith("/")) return !url.startsWith("//");
  return /^https?:\/\//i.test(url) && URL.canParse(url);
}

const NOT_DISPLAYED = new Set(["style", "script", "template", "noscript"]);

/** `hidden` 屬性或 `display:none`：元素與其內容都不顯示。 */
const isHidden = (name: string, { hidden, style = "" }: Record<string, string>) =>
  NOT_DISPLAYED.has(name) || hidden !== undefined || /(?:^|;)\s*display\s*:\s*none\b/i.test(style);

/** 寬或高在 1 以下，例如追蹤像素。 */
const isTiny = ({ width = "", height = "", style = "" }: Record<string, string>) =>
  [width, height].some((size) => Number.parseFloat(size) <= 1)
  || [...style.matchAll(/(?:^|;)\s*(?:width|height)\s*:\s*([\d.]+)(?:px)?\s*(?=;|!|$)/gi)].some(([, size]) => Number(size) <= 1);

/** 內文第一張看得見且可安全讀取的圖；讀不到時為 null。 */
export function firstContentImage(html: string): CaseCover | null {
  let found: CaseCover | null = null;
  /** 開啟中的元素是否隱藏；內層沿用外層。 */
  const hidden: boolean[] = [];
  const parser = new Parser({
    onopentag(name, attributes) {
      hidden.push(Boolean(hidden.at(-1)) || isHidden(name, attributes));
      if (found || name !== "img" || hidden.at(-1) || isTiny(attributes)) return;
      const image = (attributes.src ?? "").trim();
      if (!isReadableImage(image)) return;
      const mobile = readMobileImage(attributes);
      found = { image, alt: (attributes.alt ?? "").trim(), ...(mobile && { mobile }) };
    },
    onclosetag() {
      hidden.pop();
    },
  });
  parser.end(html);
  return found;
}

/** 案例封面 → 文章封面 → 內文第一張圖；都沒有時為 null，畫面不留圖框。 */
export function resolveCaseCover(post: {
  caseCoverImage?: string | null; caseCoverImageAlt?: string | null;
  coverImage?: string | null; coverImageAlt?: string | null;
  /** 列表查詢不讀內文，省略時只看前兩者。 */
  content?: string;
}): CaseCover | null {
  const own = post.caseCoverImage?.trim();
  if (own) return { image: own, alt: post.caseCoverImageAlt?.trim() ?? "" };
  const cover = post.coverImage?.trim();
  if (cover) return { image: cover, alt: post.coverImageAlt?.trim() ?? "" };
  return post.content ? firstContentImage(post.content) : null;
}
