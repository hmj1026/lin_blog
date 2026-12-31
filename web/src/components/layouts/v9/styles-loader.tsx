"use client";

import dynamic from "next/dynamic";

/** 所有版型登錄在同一個對照表，直接匯入會讓每一頁都載入 V9 的樣式與字型；延遲匯入後只有 V9 的頁面會載入。 */
export const V9StylesLoader = dynamic(() => import("./styles").then((module) => module.V9Styles));
