/**
 * TOC (Table of Contents) 工具函式
 * 用於解析 HTML 內容中的標題，生成目錄索引
 * 
 * 輸入須為已消毒的 HTML（見 `@/lib/content-pipeline`）；使用與 sanitize-html 相同的解析器，支援：
 * - 巢狀標籤（如 <h2><code>Title</code></h2>）
 * - HTML entities（&amp;, &lt; 等）
 * - 換行與空白
 * - 重複 ID 檢測
 */

import { DomUtils, parseDocument } from "htmlparser2";

export type TocItem = {
  id: string;
  text: string;
  level: number;
};

/** 依文件順序找出所有 H2／H3；`openTagEnd` 是起始標籤 `>` 在原文的位置（沒有內容時無意義）。 */
function findHeadings(html: string) {
  const document = parseDocument(html, { withStartIndices: true });
  return DomUtils.getElementsByTagName((name) => name === "h2" || name === "h3", document).map((heading) => ({
    id: heading.attribs.id,
    text: DomUtils.innerText(heading).trim(),
    level: heading.name === "h2" ? 2 : 3,
    openTagEnd: (heading.firstChild?.startIndex ?? 0) - 1,
  }));
}

/**
 * 為 HTML 中的 H2/H3 標題添加唯一 ID，並回傳標題清單
 * 
 * 此函式整合了 ID 產生與標題擷取邏輯，確保：
 * 1. 所有 H2/H3 都有唯一 ID（已有 ID 保留，無 ID 自動產生）
 * 2. 回傳的 TocItem 陣列與處理後的 HTML 完全一致
 * 3. 避免 ID 碰撞（檢查既有 ID，產生唯一編號）
 * 
 * @param html - 文章 HTML 內容
 * @returns { html: 處理後的 HTML, items: TocItem 陣列 }
 */
export function processHeadings(html: string): {
  html: string;
  items: TocItem[];
} {
  if (!html) return { html: "", items: [] };

  const headings = findHeadings(html);
  const existingIds = new Set(headings.map((heading) => heading.id));
  const items: TocItem[] = [];
  let autoIdIndex = 0;
  let result = "";
  let copiedTo = 0;

  for (const { id: existingId, text, level, openTagEnd } of headings) {
    // 跳過空標題
    if (!text) continue;

    let id = existingId;

    // 若無 ID，產生唯一 ID 並插入起始標籤，其餘原文不變
    if (!id) {
      do {
        id = `toc-${autoIdIndex++}`;
      } while (existingIds.has(id));

      result += `${html.slice(copiedTo, openTagEnd)} id="${id}"`;
      copiedTo = openTagEnd;
    }

    items.push({ id, text, level });
  }

  return { html: result + html.slice(copiedTo), items };
}

/**
 * 從 HTML 字串中解析 H2/H3 標題（僅讀取，不修改）
 * 
 * @deprecated 建議使用 processHeadings() 以確保 ID 與 HTML 同步
 * @param html - 文章 HTML 內容
 * @returns TocItem 陣列，包含標題 ID、文字與層級
 */
export function extractHeadings(html: string): TocItem[] {
  if (!html) return [];

  return findHeadings(html)
    .map(({ id, text, level }, index) => ({ id: id || `toc-${index}`, text, level }))
    .filter((item) => item.text);
}

/**
 * 為 HTML 中無 ID 的 H2/H3 標題添加唯一 ID
 * 
 * @deprecated 建議使用 processHeadings() 以避免重複處理與 ID 不同步問題
 * @param html - 文章 HTML 內容
 * @returns 處理後的 HTML，所有 H2/H3 都有 ID 屬性
 */
export function addHeadingIds(html: string): string {
  if (!html) return html;

  return processHeadings(html).html;
}
