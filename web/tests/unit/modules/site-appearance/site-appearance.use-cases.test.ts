import { describe, expect, it, vi } from "vitest";
import { createSiteAppearanceUseCases } from "@/modules/site-appearance/application/use-cases";

/** 以記憶體保存版型的假 repository。 */
function setup(stored: "CLASSIC" | "EDITORIAL" | null = null) {
  let layout = stored;
  const repo = {
    getLayout: vi.fn(async () => layout),
    setLayout: vi.fn(async (next: "CLASSIC" | "EDITORIAL") => { layout = next; }),
  };
  return { repo, useCases: createSiteAppearanceUseCases({ repo }) };
}

describe("站點外觀", () => {
  it("尚未選擇版型時使用經典版型", async () => {
    expect(await setup().useCases.getLayout()).toBe("CLASSIC");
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
