import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ClassicCopyForm } from "@/components/admin/classic-copy-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/admin/post-form/cover-uploader", () => ({
  CoverUploader: ({ onCoverChange }: { onCoverChange: (url: string) => void }) => (
    <button type="button" onClick={() => onCoverChange("/api/files/new")}>換 Hero 圖片</button>
  ),
}));

const fetchMock = vi.fn();
const settings = {
  heroBadge: "徽章", heroTitle: "主標", heroSubtitle: "副標", heroImage: null,
  featuredTitle: null, featuredDesc: null, categoriesTitle: null, categoriesDesc: null,
  latestTitle: null, latestDesc: null, communityTitle: null, communityDesc: null,
};
const save = () => userEvent.click(screen.getByRole("button", { name: "儲存經典版文案" }));
const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body as string);

describe("經典版專用文案", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset().mockImplementation(async () => Response.json({ success: true, data: {} }));
  });

  it("標示經典版專用、儲存後立即公開，並提供變更紀錄", () => {
    render(<ClassicCopyForm initialSettings={settings} active />);

    expect(screen.getByRole("heading", { name: "經典版專用文案" })).toBeVisible();
    expect(screen.getByText(/儲存後立即公開，沒有草稿/)).toBeVisible();
    expect(screen.getByRole("button", { name: "經典版文案 變更紀錄" })).toBeVisible();
    expect(screen.getByLabelText("熱門精選標題")).toHaveValue("熱門精選：近期最受討論的文章");
  });

  it("未啟用經典版時說明目前不影響前台，仍可編輯", () => {
    render(<ClassicCopyForm initialSettings={settings} active={false} />);

    expect(screen.getByText(/目前啟用的不是經典版/)).toBeVisible();
    expect(screen.getByLabelText("Hero 主標題")).toBeEnabled();
  });

  it("只送出自己改過的欄位", async () => {
    render(<ClassicCopyForm initialSettings={settings} active />);
    expect(screen.getByRole("button", { name: "儲存經典版文案" })).toBeDisabled();

    await userEvent.clear(screen.getByLabelText("Hero 主標題"));
    await userEvent.type(screen.getByLabelText("Hero 主標題"), "新主標");
    await userEvent.click(screen.getByRole("button", { name: "換 Hero 圖片" }));
    await save();

    expect(fetchMock).toHaveBeenCalledWith("/api/site-settings", expect.objectContaining({ method: "PUT" }));
    expect(sent()).toEqual({ heroTitle: "新主標", heroImage: "/api/files/new" });
    expect(await screen.findByText(/上次儲存/)).toBeVisible();
  });

  it("儲存失敗時保留輸入並顯示原因", async () => {
    fetchMock.mockImplementation(async () => Response.json({ success: false, message: "沒有權限" }, { status: 403 }));
    render(<ClassicCopyForm initialSettings={settings} active />);

    await userEvent.type(screen.getByLabelText("Hero 副標題"), "改");
    await save();

    expect(await screen.findByText("沒有權限")).toBeVisible();
    expect(screen.getByLabelText("Hero 副標題")).toHaveValue("副標改");
  });

  it("取消變更前先確認，確認後回到已儲存的內容", async () => {
    render(<ClassicCopyForm initialSettings={settings} active />);
    await userEvent.type(screen.getByLabelText("Hero 主標題"), "改");

    await userEvent.click(screen.getByRole("button", { name: "取消經典版變更" }));
    expect(screen.getByLabelText("Hero 主標題")).toHaveValue("主標改");
    await userEvent.click(screen.getByRole("button", { name: "放棄變更" }));

    expect(screen.getByLabelText("Hero 主標題")).toHaveValue("主標");
  });
});
