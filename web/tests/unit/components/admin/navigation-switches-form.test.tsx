import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NavigationSwitchesForm } from "@/components/admin/navigation-switches-form";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));

const fetchMock = vi.fn();
const about = () => screen.getByRole("checkbox", { name: "關於我：公開頁面並顯示在導覽" });
const blog = () => screen.getByRole("checkbox", { name: "文章總覽：顯示在導覽" });
const save = () => screen.getByRole("button", { name: "儲存導覽開關" });

describe("導覽開關", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset().mockImplementation(async () => Response.json({ success: true, data: {} }));
  });

  it("儲存前就說明會立即影響頁面公開狀態", () => {
    render(<NavigationSwitchesForm initialSettings={{ showBlogLink: true, showAbout: true, showCases: true }} />);

    expect(screen.getByText(/儲存後立即生效/)).toHaveTextContent("關閉「關於我」後 /about 回應 404");
    expect(screen.getByText(/儲存後立即生效/)).toHaveTextContent("關閉「實戰案例」後案例列表與內頁回應 404");
    expect(save()).toBeDisabled();
  });

  it.each([
    ["關於我", about, { showAbout: false }],
    ["文章總覽", blog, { showBlogLink: false }],
  ])("關閉%s只送出該開關", async (_name, toggle, payload) => {
    render(<NavigationSwitchesForm initialSettings={{ showBlogLink: true, showAbout: true, showCases: true }} />);

    await userEvent.click(toggle());
    await userEvent.click(save());

    expect(fetchMock).toHaveBeenCalledWith("/api/site-settings", expect.objectContaining({ method: "PUT" }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual(payload);
    expect(await screen.findByText(/上次儲存/)).toBeVisible();
    // 側欄的啟用標記由伺服器端產生
    expect(refresh).toHaveBeenCalled();
  });
});
