import { expect, it } from "vitest";
import { newSlugError, nextAvailableSlug, normalizeSlug, slugFromTitle } from "@/modules/posts/domain/slug";

it.each([
  ["Hello World", "hello-world"], ["Hello! World?", "hello-world"], ["Hello   World", "hello-world"],
  ["Hello---World", "hello-world"], ["-Hello World-", "hello-world"], ["", ""], ["   ", ""],
  ["你好世界", "你好世界"], ["Café Art", "café-art"], ["ＡＢＣ　１２", "abc-12"],
  ["𠀀".repeat(81), "𠀀".repeat(80)], ["文".repeat(79) + " 字", "文".repeat(79)],
])("從標題產生正規代稱（第 %# 筆）", (title, expected) => {
  const slug = slugFromTitle(title);
  expect(slug).toBe(expected);
  expect(normalizeSlug(slug)).toBe(slug);
});

it("選最小可用尾碼並保留完整字元", () => {
  const base = "𠀀".repeat(80);
  expect(nextAvailableSlug(base, new Set())).toBe(base);
  const stem = "𠀀".repeat(78);
  expect(nextAvailableSlug(base, new Set([base, stem + "-2", stem + "-4"]))).toBe(stem + "-3");
});

it("新規則沿用原檢查並禁止中間空白及百分號", () => {
  expect(newSlugError(" ab ")).toBeFalsy();
  for (const slug of ["a b", "a　b", "a%", "a/b", ""]) expect(newSlugError(slug)).toBeTruthy();
});
