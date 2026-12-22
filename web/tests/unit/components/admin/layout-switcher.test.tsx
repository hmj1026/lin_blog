import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LayoutSwitcher } from "@/components/admin/layout-switcher";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

/** 按下啟用後，在確認對話框選擇指定的按鈕。 */
async function choose(label: string, button: string) {
  await userEvent.click(screen.getByRole("button", { name: `啟用「${label}」` }));
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: button }));
}

describe("版型切換", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("確認後啟用，並可再切回", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: true, data: { layout: "EDITORIAL" } })));
    render(<LayoutSwitcher activeLayout="CLASSIC" />);
    await choose("編輯風", "確認啟用");

    expect(await screen.findByRole("status")).toHaveTextContent("已啟用「編輯風」版型");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ layout: "EDITORIAL" });
    expect(screen.getByRole("button", { name: "啟用「經典」" })).toBeEnabled();
    expect(refresh).toHaveBeenCalled();
  });

  it("取消確認時不送出", async () => {
    render(<LayoutSwitcher activeLayout="CLASSIC" />);
    await choose("編輯風", "取消");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("失敗時維持原版型並顯示原因", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: false, message: "沒有權限" }), { status: 403 }));
    render(<LayoutSwitcher activeLayout="CLASSIC" />);
    await choose("編輯風", "確認啟用");
    expect(await screen.findByRole("alert")).toHaveTextContent("沒有權限");
    expect(screen.getByRole("button", { name: "啟用「編輯風」" })).toBeEnabled();
  });

  it("兩種版型都能在新分頁預覽", () => {
    render(<LayoutSwitcher activeLayout="CLASSIC" />);
    for (const label of ["經典", "編輯風"]) {
      const form = screen.getByRole("button", { name: `預覽「${label}」（開新分頁）` }).closest("form");
      expect(form).toHaveAttribute("action", "/api/preview/layout");
      expect(form).toHaveAttribute("target", "_blank");
    }
  });
});
