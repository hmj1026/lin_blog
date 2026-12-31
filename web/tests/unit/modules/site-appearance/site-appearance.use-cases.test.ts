import { describe, expect, it, vi } from "vitest";
import { createSiteAppearanceUseCases } from "@/modules/site-appearance/application/use-cases";

/** 以記憶體保存版型的假 repository。 */
function setup(stored: string | null = null) {
  const onInvalid = vi.fn();
  const repo = {
    getLayout: vi.fn(async () => (stored === null ? null : { layoutKey: stored, selection: null })),
    getHomepage: vi.fn(async () => null),
    getLayoutContent: vi.fn(async () => null),
  };
  return { repo, onInvalid, useCases: createSiteAppearanceUseCases({ repo, onInvalid }) };
}

describe("站點外觀", () => {
  it("尚未選擇版型時使用經典版型", async () => {
    expect(await setup().useCases.getLayout()).toBe("CLASSIC");
  });

  it.each(["MAGAZINE", "constructor", ""])("不認得的版型代號 %j 改用經典版並回報", async (stored) => {
    const { useCases, onInvalid } = setup(stored);
    expect(await useCases.getLayout()).toBe("CLASSIC");
    expect(onInvalid.mock.calls).toEqual([[{ part: "layout", key: stored, reason: "unknown" }]]);
  });

  it("讀取失敗時拋錯，不當成不認得的代號（ADR-0008）", async () => {
    const { repo, useCases, onInvalid } = setup();
    repo.getLayout.mockRejectedValue(new Error("db down"));
    await expect(useCases.getLayout()).rejects.toThrow("db down");
    expect(onInvalid).not.toHaveBeenCalled();
  });
});
