import { beforeEach, describe, expect, it, vi } from "vitest";
import { getActiveLayout } from "@/lib/server/active-layout";
import { getPreviewLayout } from "@/lib/server/draft-preview";
import { siteAppearanceQueries } from "@/lib/server-queries";

vi.mock("@/lib/server/draft-preview", () => ({ getPreviewLayout: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({ siteAppearanceQueries: { getLayout: vi.fn() } }));

describe("目前要顯示的版型", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getPreviewLayout).mockResolvedValue(null);
    vi.mocked(siteAppearanceQueries.getLayout).mockResolvedValue("CLASSIC");
  });

  it("沒有預覽時使用啟用中的版型", async () => {
    expect(await getActiveLayout()).toEqual({ layout: "CLASSIC", previewing: false });
  });

  it("預覽優先於啟用中的版型", async () => {
    vi.mocked(getPreviewLayout).mockResolvedValue("EDITORIAL");
    expect(await getActiveLayout()).toEqual({ layout: "EDITORIAL", previewing: true });
  });

  it("讀取失敗時拋錯，不回退成預設版型（ADR-0008）", async () => {
    vi.mocked(siteAppearanceQueries.getLayout).mockRejectedValue(new Error("db down"));
    await expect(getActiveLayout()).rejects.toThrow("db down");
  });
});
