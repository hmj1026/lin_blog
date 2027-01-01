import { describe, expect, it } from "vitest";
import { ApiException, badRequest, notFoundError } from "@/lib/errors";

describe("errors", () => {
  it.each([
    ["ApiException 預設狀態碼為 400", () => new ApiException("Test error"), "Test error", 400],
    ["ApiException 指定狀態碼", () => new ApiException("Forbidden", 403), "Forbidden", 403],
    ["badRequest 建立 400 錯誤", () => badRequest("Invalid input"), "Invalid input", 400],
    ["notFoundError 預設訊息", () => notFoundError(), "Not found", 404],
    ["notFoundError 自訂訊息", () => notFoundError("User not found"), "User not found", 404],
  ])("%s", (_name, create, expectedMessage, expectedStatus) => {
    const error = create();
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe(expectedMessage);
    expect(error.status).toBe(expectedStatus);
  });
});
