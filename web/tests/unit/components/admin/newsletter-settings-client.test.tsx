import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NewsletterSettingsClient } from "@/components/admin/newsletter-settings-client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());

describe("Newsletter settings controls", () => {
  it("shows both switches read-only without configure permission", () => {
    render(<NewsletterSettingsClient canConfigure={false} initialSettings={{ showNewsletter: true, newsletterEmailEnabled: false }} />);
    expect(screen.getByRole("checkbox", { name: "接受訂閱申請" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "允許寄送訂閱服務信件" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "儲存訂閱設定" })).not.toBeInTheDocument();
  });

  it("persists only the changed switch and announces success", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ success: true, data: { showNewsletter: true, newsletterEmailEnabled: true } })));
    vi.stubGlobal("fetch", fetchMock);
    render(<NewsletterSettingsClient canConfigure initialSettings={{ showNewsletter: true, newsletterEmailEnabled: false }} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "允許寄送訂閱服務信件" }));
    fireEvent.click(screen.getByRole("button", { name: "儲存訂閱設定" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("訂閱設定已儲存"));
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({ newsletterEmailEnabled: true });
  });
});
