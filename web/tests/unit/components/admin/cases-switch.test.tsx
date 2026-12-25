import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NavigationSwitchesForm } from "@/components/admin/navigation-switches-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

describe("導覽開關裡的案例頁開關", () => {
  it("關閉後只送出開關本身", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: {} })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<NavigationSwitchesForm initialSettings={{ showBlogLink: true, showAbout: false, showCases: true }} />);
    const toggle = screen.getByRole("checkbox", { name: "實戰案例：公開案例頁並顯示在導覽" });
    expect(toggle).toBeChecked();

    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: "儲存導覽開關" }));

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ showCases: false });
  });
});
