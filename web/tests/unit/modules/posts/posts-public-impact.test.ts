import { describe, expect, it } from "vitest";
import { changeAffectsPublicSite } from "@/modules/posts/domain/rules";

describe("changeAffectsPublicSite", () => {
  it.each([
    ["DRAFT", "DRAFT", false],
    ["DRAFT", "PUBLISHED", true],
    ["DRAFT", "SCHEDULED", true],
    ["PUBLISHED", "DRAFT", true],
    ["PUBLISHED", "PUBLISHED", true],
    ["SCHEDULED", "DRAFT", true],
    ["SCHEDULED", "PUBLISHED", true],
  ] as const)("%s → %s 回傳 %s", (before, after, expected) => {
    expect(changeAffectsPublicSite(before, after)).toBe(expected);
  });
});
