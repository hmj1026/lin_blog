import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SiteSettingsForm } from "@/components/admin/site-settings-form";

vi.mock("@/components/admin/post-form/cover-uploader", () => ({ CoverUploader: () => null }));

describe("站點設定的案例頁開關", () => {
  it("關閉後只送出開關本身", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: {} })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<SiteSettingsForm initialSettings={{ showCases: true, showBlogLink: true } as never} />);
    const toggle = screen.getByRole("checkbox", { name: "顯示實戰案例頁" });
    expect(toggle).toBeChecked();

    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: /儲存/ }));

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ showCases: false });
  });
});
