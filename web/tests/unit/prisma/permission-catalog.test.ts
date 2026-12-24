import { describe, it, expect } from "vitest";
import { PERMISSIONS, EDITOR_PERMISSION_KEYS } from "../../../prisma/permission-catalog";

describe("permission catalog: subscribers:view", () => {
  it("grants Newsletter configuration only to ADMIN by default", () => {
    expect(PERMISSIONS.some((permission) => permission.key === "subscribers:configure")).toBe(true);
    expect(EDITOR_PERMISSION_KEYS).not.toContain("subscribers:configure");
  });
  it("includes subscribers:view in the full permission catalog so ADMIN (which maps over every catalog entry) is granted it", () => {
    expect(PERMISSIONS.some((p) => p.key === "subscribers:view")).toBe(true);
  });

  it("does not grant subscribers:view to EDITOR by default", () => {
    expect(EDITOR_PERMISSION_KEYS).not.toContain("subscribers:view");
  });

  it("只讓 ADMIN 預設取得 audit:view", () => {
    expect(PERMISSIONS.some((permission) => permission.key === "audit:view")).toBe(true);
    expect(EDITOR_PERMISSION_KEYS).not.toContain("audit:view");
  });

  it.each(["inquiries:manage", "exports:download"])("%s 只讓 ADMIN 預設取得", (key) => {
    expect(PERMISSIONS.some((permission) => permission.key === key)).toBe(true);
    expect(EDITOR_PERMISSION_KEYS).not.toContain(key);
  });

  it("新安裝的 EDITOR 預設含分類、標籤與頁面草稿，但不能發布", () => {
    expect([...EDITOR_PERMISSION_KEYS].sort()).toEqual(
      ["admin:access", "analytics:view", "categories:manage", "pages:draft", "posts:write", "tags:manage", "uploads:write"]
    );
    expect(EDITOR_PERMISSION_KEYS).not.toContain("settings:manage");
  });
});
