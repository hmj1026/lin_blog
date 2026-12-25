import { describe, expect, it } from "vitest";

import { getApiErrorMessage, isApiSuccess, requestErrorMessage } from "@/lib/api-client";

describe("api-client helpers", () => {
  it("isApiSuccess requires both res.ok and json.success", () => {
    expect(isApiSuccess({ ok: true } as Response, { success: true, data: 1 })).toBe(true);
    expect(isApiSuccess({ ok: false } as Response, { success: true, data: 1 })).toBe(false);
    expect(isApiSuccess({ ok: true } as Response, { success: false })).toBe(false);
  });

  it("getApiErrorMessage returns the server message, else the fallback", () => {
    expect(getApiErrorMessage({ success: false, message: "伺服器錯誤" }, "新增失敗")).toBe("伺服器錯誤");
    expect(getApiErrorMessage({ success: false }, "新增失敗")).toBe("新增失敗");
  });

  it("never yields an empty message even on an anomalous success envelope", () => {
    // 非 2xx 卻回 success:true 的異常 envelope：仍回傳 fallback，避免拋出空訊息的 Error。
    expect(getApiErrorMessage({ success: true, data: 1 }, "新增失敗")).toBe("新增失敗");
  });
});

describe("requestErrorMessage", () => {
  it.each([
    ["斷線時以中文說明", new TypeError("Failed to fetch"), "儲存失敗：無法連線，請檢查網路後再試"],
    ["回應不是 JSON 時不顯示解析錯誤", new SyntaxError("Unexpected token <"), "儲存失敗"],
    ["伺服器說明的原因照原文顯示", new Error("代稱已被使用"), "代稱已被使用"],
    ["拋出的不是錯誤物件", "x", "儲存失敗"],
  ])("%s", (_name, error, expected) => {
    expect(requestErrorMessage(error, "儲存失敗")).toBe(expected);
  });
});
