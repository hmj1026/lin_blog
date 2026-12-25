import { describe, expect, it } from "vitest";
import { safeAdminPath } from "@/lib/utils/safe-admin-path";

describe("safeAdminPath", () => {
  it.each([
    "/admin",
    "/admin/",
    "/admin/posts",
    "/admin/posts?q=a%20b&page=2",
    "/admin/about#draft",
  ])("保留後台路徑 %s", (from) => {
    expect(safeAdminPath(from)).toBe(from);
  });

  it.each([
    ["沒有參數", null],
    ["空字串", ""],
    ["協定相對網址", "//evil.example"],
    ["反斜線", "/\\evil.example"],
    ["Tab", "/\t/evil.example"],
    ["後台路徑夾 Tab", "/admin\t/posts"],
    ["絕對網址", "https://evil.example/admin"],
    ["編碼斜線", "%2F%2Fevil.example"],
    ["開頭後的編碼斜線", "/%2F%2Fevil.example"],
    ["上層目錄", "/..//evil.example"],
    ["由後台跳出", "/admin/..//evil.example"],
    ["編碼的上層目錄", "/admin/%2e%2e/blog"],
    ["javascript", "javascript:alert(1)"],
    ["相近路徑", "/adminx"],
    ["相對路徑", "admin/posts"],
    ["公開頁", "/blog"],
  ])("%s 回到 /admin", (_case, from) => {
    expect(safeAdminPath(from)).toBe("/admin");
  });
});
