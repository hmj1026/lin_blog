"use client";

import { Noto_Sans_TC, Noto_Serif_TC } from "next/font/google";
import "./v9.css";

// 依字元範圍分成許多小檔，瀏覽器只下載頁面用到的；不預先載入。固定字重比可變字重小約一半。
// 標題用宋體 600；黑體只有 400，粗體由 v9.css 改用系統字型。v9.css 以字型名稱引用
const serif = Noto_Serif_TC({ weight: "600", display: "swap", preload: false, adjustFontFallback: false, variable: "--v9-serif-loaded" });
const sans = Noto_Sans_TC({ weight: "400", display: "swap", preload: false, adjustFontFallback: false, variable: "--v9-sans-loaded" });

/** 只用來帶入樣式與字型，本身沒有內容。 */
export function V9Styles() {
  return <span hidden className={`${serif.variable} ${sans.variable}`} />;
}
