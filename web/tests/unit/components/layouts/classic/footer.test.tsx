import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Footer } from "@/components/layouts/classic/footer";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  listActiveCategories: vi.fn(),
}));

vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listActiveCategories: mocks.listActiveCategories },
  siteSettingsQueries: { getDefault: mocks.getSettings },
}));
vi.mock("@/components/logo", () => ({ Logo: () => <div>Logo</div> }));
vi.mock("@/components/social-links", () => ({ SocialLinks: () => null }));

describe("Footer", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSettings.mockResolvedValue(null);
    mocks.listActiveCategories.mockResolvedValue([]);
  });

  it.each([
    ["站點設定", mocks.getSettings],
    ["導覽分類", mocks.listActiveCategories],
  ])("%s讀取失敗時拋錯，不以預設內容呈現", async (_name, read) => {
    read.mockRejectedValue(new Error("db down"));

    await expect(Footer()).rejects.toThrow("db down");
  });

  it("沒有任何導覽分類時不顯示寫死的分類連結", async () => {
    render(await Footer());

    expect(screen.queryByText(/^分類：/)).toBeNull();
  });
});
