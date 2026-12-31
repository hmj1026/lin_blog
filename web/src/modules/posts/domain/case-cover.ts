import { Parser } from "htmlparser2";

/** 本檔不依賴資料庫，後台預覽與伺服器共用同一套順序。 */

export type CaseCover = { image: string; alt: string };

/** 解碼後的網址只接受站內絕對路徑與 http(s)。 */
function isReadableImage(url: string) {
  if (/[\\\s]/.test(url)) return false;
  if (url.startsWith("/")) return !url.startsWith("//");
  return /^https?:\/\//i.test(url) && URL.canParse(url);
}

const NOT_DISPLAYED = new Set(["style", "script", "template", "noscript"]);

/** 內文第一張可安全讀取的圖；讀不到時為 null。 */
export function firstContentImage(html: string): CaseCover | null {
  let found: CaseCover | null = null;
  let hidden = 0;
  const parser = new Parser({
    onopentag(name, { src = "", alt = "" }) {
      if (NOT_DISPLAYED.has(name)) hidden += 1;
      const image = src.trim();
      if (!found && !hidden && name === "img" && isReadableImage(image)) found = { image, alt: alt.trim() };
    },
    onclosetag(name) {
      if (NOT_DISPLAYED.has(name)) hidden -= 1;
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
