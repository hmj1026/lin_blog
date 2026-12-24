import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { NewsletterSettingsClient } from "@/components/admin/newsletter-settings-client";
import { NewsletterSubscriptionListClient } from "@/components/admin/newsletter-subscription-list-client";
import { buildAdminNavigation } from "@/lib/admin-navigation";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  refresh.mockReset();
});

const SETTINGS = {
  showNewsletter: true, newsletterEmailEnabled: false, newsletterRetentionDays: 180,
  newsletterDailyLimit: 80, newsletterMonthlyLimit: 2400, newsletterBackfillDailyLimit: 60,
  newsletterTitle: "週報", newsletterDesc: null, newsletterConfirmHint: null,
};

const row = (overrides: object) => ({
  id: "s1", name: "Reader", email: "reader@example.com", status: "CONFIRMED" as const, consentNoticeVersion: "2026-09-05-v1",
  placement: "ARTICLE" as const, createdAt: "2026-01-02T03:04:05.000Z", requestedAt: "2026-01-02T03:04:05.000Z",
  confirmedAt: null, lastUnsubscribedAt: null, ...overrides,
});

const LIST = {
  items: [row({}), row({ id: "s2", email: "gone@example.com", status: "UNSUBSCRIBED" as const, placement: null })],
  filters: { search: "read er", status: "CONFIRMED" as const },
  pagination: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
  counts: { PENDING: 0, CONFIRMED: 1, UNSUBSCRIBED: 1 },
  growth: { last7Days: 0, last30Days: 0 },
};

const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });

describe("電子報選單與區塊設定", () => {
  it("選單名稱是電子報", () => {
    const items = buildAdminNavigation({ permissions: ["subscribers:view"], showAbout: false })[0].items;
    expect(items).toEqual([{ href: "/admin/subscribers", label: "電子報" }]);
  });

  it("只送出這張表單變更的文案欄位", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => json({ success: true, data: { ...SETTINGS, newsletterDesc: "新的說明" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<NewsletterSettingsClient canConfigure initialSettings={SETTINGS} />);
    expect(screen.getByRole("textbox", { name: "訂閱區塊標題" })).toHaveValue("週報");

    await userEvent.type(screen.getByRole("textbox", { name: "訂閱區塊說明" }), "新的說明");
    await userEvent.click(screen.getByRole("button", { name: "儲存訂閱設定" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("訂閱設定已儲存"));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/subscribers/settings");
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({ newsletterDesc: "新的說明" });
  });

  it("改了又清空等於沒有變更", async () => {
    render(<NewsletterSettingsClient canConfigure initialSettings={SETTINGS} />);
    const hint = screen.getByRole("textbox", { name: "確認信提示" });

    await userEvent.type(hint, "a");
    await userEvent.clear(hint);

    expect(screen.getByRole("button", { name: "儲存訂閱設定" })).toBeDisabled();
  });

  it("沒有設定權限時文案唯讀", () => {
    render(<NewsletterSettingsClient canConfigure={false} initialSettings={SETTINGS} />);
    for (const name of ["訂閱區塊標題", "訂閱區塊說明", "確認信提示"]) {
      expect(screen.getByRole("textbox", { name })).toBeDisabled();
    }
  });
});

describe("名單欄位、匯出與永久刪除", () => {
  it("顯示同意版本與訂閱位置，舊資料顯示未記錄", () => {
    render(<NewsletterSubscriptionListClient {...LIST} />);

    expect(screen.getByRole("columnheader", { name: "訂閱位置" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "文章頁" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "未記錄" })).toBeInTheDocument();
    expect(screen.getAllByText("2026-09-05-v1")).toHaveLength(2);
  });

  it("沒有權限時不顯示匯出與刪除，也沒有恢復訂閱的操作", () => {
    render(<NewsletterSubscriptionListClient {...LIST} />);

    expect(screen.queryByRole("button", { name: /匯出|刪除|恢復|重新訂閱/ })).toBeNull();
  });

  it("匯出前提醒無法收回，確認後依目前條件下載", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => json({ success: false, message: "匯出失敗訊息" }, 500));
    vi.stubGlobal("fetch", fetchMock);
    render(<NewsletterSubscriptionListClient {...LIST} canExport />);

    await userEvent.click(screen.getByRole("button", { name: "匯出 CSV" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("下載後無法收回");
    expect(dialog).toHaveTextContent("不受網站保存期限控制");
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole("button", { name: "確認匯出" }));

    // 搜尋字串可能是 Email，只放在請求內容
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/subscribers/export", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "CONFIRMED", q: "read er" }),
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("匯出失敗訊息");
  });

  it("輸入完整 Email 後才能永久刪除，並顯示不可逆提醒", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => json({ success: true, data: { erased: true } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<NewsletterSubscriptionListClient {...LIST} canErase />);

    await userEvent.click(screen.getByRole("button", { name: "永久刪除 reader@example.com" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("note")).toHaveTextContent(/無法還原.*備份/);
    expect(within(dialog).queryByRole("checkbox")).toBeNull();
    const confirm = within(dialog).getByRole("button", { name: "永久刪除" });
    expect(confirm).toBeDisabled();

    await userEvent.type(within(dialog).getByRole("textbox"), "reader@example.co");
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByRole("textbox"), "m");
    await userEvent.click(confirm);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/subscribers/s1", expect.objectContaining({
      method: "DELETE", body: JSON.stringify({ email: "reader@example.com", confirmedRequest: false }),
    }));
    expect(screen.getByRole("status")).toHaveTextContent("已永久刪除");
    expect(refresh).toHaveBeenCalled();
  });

  it("名單載入後才取消訂閱：伺服器要求時出現確認勾選，可直接重送", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ success: false, message: "請先確認當事人已提出刪除要求", code: "CONFIRMATION_REQUIRED" }, 400))
      .mockResolvedValueOnce(json({ success: true, data: { erased: true } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<NewsletterSubscriptionListClient {...LIST} canErase />);

    await userEvent.click(screen.getByRole("button", { name: "永久刪除 reader@example.com" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByRole("textbox"), "reader@example.com");
    const confirm = within(dialog).getByRole("button", { name: "永久刪除" });
    await userEvent.click(confirm);

    const checkbox = await within(dialog).findByRole("checkbox", { name: "當事人已提出刪除要求" });
    expect(confirm).toBeDisabled();
    await userEvent.click(checkbox);
    await userEvent.click(confirm);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(JSON.parse(fetchMock.mock.calls[1][1]?.body as string)).toEqual({ email: "reader@example.com", confirmedRequest: true });
  });

  it.each([404, 409])("被拒絕（%i）後關閉對話框時重新讀取名單", async (status) => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => json({ success: false, message: "拒絕原因" }, status)));
    render(<NewsletterSubscriptionListClient {...LIST} canErase />);

    await userEvent.click(screen.getByRole("button", { name: "永久刪除 reader@example.com" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByRole("textbox"), "reader@example.com");
    await userEvent.click(within(dialog).getByRole("button", { name: "永久刪除" }));
    await within(dialog).findByRole("alert");
    expect(refresh).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "取消" }));

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("hydration 完成前設定表單全部停用", () => {
    const html = renderToString(<NewsletterSettingsClient canConfigure initialSettings={SETTINGS} />);
    const fieldsets = html.match(/<fieldset[^>]*>/g)!;

    expect(fieldsets).toHaveLength(2);
    for (const fieldset of fieldsets) expect(fieldset).toContain("disabled");
  });

  it("已取消者另外勾選當事人要求；取消對話框不送出", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => json({ success: false, message: "信件正在寄送，請稍後再試" }, 409));
    vi.stubGlobal("fetch", fetchMock);
    render(<NewsletterSubscriptionListClient {...LIST} canErase />);
    const open = screen.getByRole("button", { name: "永久刪除 gone@example.com" });

    await userEvent.click(open);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(open);
    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "永久刪除" });
    await userEvent.type(within(dialog).getByRole("textbox"), "gone@example.com");
    expect(confirm).toBeDisabled();
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "當事人已提出刪除要求" }));
    await userEvent.click(confirm);

    // 失敗時留在對話框，保留已輸入內容
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("請稍後再試");
    expect(within(dialog).getByRole("textbox")).toHaveValue("gone@example.com");
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({ email: "gone@example.com", confirmedRequest: true });
  });
});
