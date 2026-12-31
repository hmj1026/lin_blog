import { expect, it } from "vitest";
import { DEFAULT_HOMEPAGE, parsePublishableHomepage } from "@/modules/site-appearance/domain/homepage";
import fallback from "../../../scripts/verify-default-homepage.json";

// 快取驗證腳本在尚未存過首頁的資料庫發布版型時，用這份內容維持原本的畫面
it("快取驗證腳本的首頁預設值與程式一致且可發布", () => {
  expect(fallback).toEqual(DEFAULT_HOMEPAGE);
  expect(() => parsePublishableHomepage(structuredClone(DEFAULT_HOMEPAGE))).not.toThrow();
});
