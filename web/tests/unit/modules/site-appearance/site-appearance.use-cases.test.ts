import { describe, expect, it, vi } from "vitest";
import { createSiteAppearanceUseCases } from "@/modules/site-appearance/application/use-cases";

/** 以記憶體保存版型的假 repository。 */
function setup(stored: string | null = null) {
  let layout = stored;
  const onInvalid = vi.fn();
  const repo = {
    getLayout: vi.fn(async () => (layout === null ? null : { layoutKey: layout, selection: null })),
    setLayout: vi.fn(async (next: string) => { layout = next; }),
    getHomepage: vi.fn(async () => null),
    saveHomepage: vi.fn(async () => undefined),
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

  it("切換後回報前後版型", async () => {
    const { useCases } = setup();
    expect(await useCases.changeLayout({ layout: "EDITORIAL" })).toEqual({ from: "CLASSIC", to: "EDITORIAL" });
    expect(await useCases.getLayout()).toBe("EDITORIAL");
  });

  it.each([{}, { layout: "MAGAZINE" }, { layout: "EDITORIAL", extra: 1 }, null])("拒絕無效的版型 %j", async (payload) => {
    const { repo, useCases } = setup("CLASSIC");
    await expect(useCases.changeLayout(payload)).rejects.toThrow();
    expect(repo.setLayout).not.toHaveBeenCalled();
  });
});
