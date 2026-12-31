/**
 * 版型宣告：有自己編排的版型支援哪些區塊、配色組與選項，以及整站可放版面圖片的位置。
 * 版型不支援的內容保留，不刪除。
 */

import { serviceId } from "@/modules/site-pages/client";

/** 只能隨首頁草稿發布的鍵。 */
export const LAYOUT_DRAFT_KEYS = ["layout", "arrangements", "sectionExtras", "placements"] as const;

/** v1.18.0 認得的版型；`layoutKey` 與舊 `layout` 欄位只寫這些值。 */
export const LEGACY_LAYOUTS = ["CLASSIC", "EDITORIAL", "NOTEBOOK"] as const;

/** `content` 的標題、說明與文章沿用共用首頁的 `featured` 區塊，不另外儲存。 */
export const LAYOUT_BLOCK_KEYS = ["hero", "content", "services", "cases", "tools", "about", "life"] as const;
export type LayoutBlockKey = (typeof LAYOUT_BLOCK_KEYS)[number];
export const LAYOUT_BLOCK_LABELS: Record<LayoutBlockKey, string> = {
  hero: "主視覺", content: "文章內容", services: "專業服務", cases: "實戰案例", tools: "行銷工具箱", about: "關於", life: "生活靈感",
};

export const PALETTE_KEYS = ["forest"] as const;
export const PALETTE_LABELS: Record<(typeof PALETTE_KEYS)[number], string> = { forest: "森林" };

export const LAYOUT_OPTION_LABELS = { showLatest: "顯示最新文章" } as const;

/**
 * 有自己編排的版型。`closed` 開頭的項目在功能完成前尚未開放（工具箱）。
 * 版型要能被選用，須在 SITE_LAYOUT_REGISTRY 與版型元件對照表註冊畫面；V9 尚未註冊。
 */
export const ARRANGEMENT_DECLARATIONS = {
  V9: {
    label: "V9",
    blocks: LAYOUT_BLOCK_KEYS,
    palettes: PALETTE_LABELS,
    options: { showLatest: true },
    closedBlocks: ["tools"] as readonly LayoutBlockKey[],
    closedPlacements: ["tools-header"] as readonly string[],
  },
} as const;
export type ArrangedLayout = keyof typeof ARRANGEMENT_DECLARATIONS;

/** 固定的版面圖片位置；服務圖片另以 `service:<固定 ID>` 表示。 */
export const PLACEMENTS = {
  "blog-header": "文章總覽頁首",
  "services-header": "服務項目頁首",
  "cases-header": "實戰案例頁首",
  "tools-header": "行銷工具箱頁首",
  "contact-header": "合作聯絡頁首",
  life: "生活靈感區塊",
  cta: "行動呼籲區塊",
} as const;

/** 服務 ID 的格式與服務項目頁相同。 */
export const isPlacementKey = (key: string) => Object.hasOwn(PLACEMENTS, key)
  || (key.startsWith("service:") && serviceId.safeParse(key.slice("service:".length)).success);

export function placementLabel(key: string) {
  if (Object.hasOwn(PLACEMENTS, key)) return PLACEMENTS[key as keyof typeof PLACEMENTS];
  return key.startsWith("service:") ? "服務圖片" : "未知位置";
}

/** `sectionExtras` 的區塊：`hero`、`about` 只有焦點（文字與圖片在共用首頁設定），其餘是完整內容。 */
export const SECTION_EXTRA_LABELS = { hero: "主視覺", about: "關於", services: "專業服務", tools: "行銷工具箱", cta: "行動呼籲" } as const;
