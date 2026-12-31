import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { InquiryList } from "@/components/admin/inquiry-list";
import { InquiryDetailClient } from "@/components/admin/inquiry-detail-client";
import { InquiryExportButton } from "@/components/admin/inquiry-export-button";
import { InquirySettingsClient } from "@/components/admin/inquiry-settings-client";
import { InquiryNotifyEmailForm } from "@/components/admin/inquiry-notify-email-form";

const fetchMock = vi.fn();
const ok = (data: unknown = {}) => new Response(JSON.stringify({ success: true, data }));
const fail = (status: number, message: string) => new Response(JSON.stringify({ success: false, message }), { status });
const sent = (call = 0) => [fetchMock.mock.calls[call][0], fetchMock.mock.calls[call][1].method, JSON.parse(fetchMock.mock.calls[call][1].body ?? "null")];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => ok());
});

const item = {
  id: "i1", name: "王小明", maskedEmail: "v***@example.test", typeName: "接案合作", status: "UNREAD" as const,
  createdAt: new Date("2026-12-25T01:30:00.000Z"), expiresAt: new Date("2027-06-22T16:30:00.000Z"), deletedAt: null, expiringSoon: false,
};
// 伺服器時區不是台北時，畫面仍以台北時間顯示
beforeEach(() => vi.stubEnv("TZ", "America/New_York"));
afterEach(() => vi.unstubAllEnvs());

describe("聯絡清單", () => {
  it("說明 180 天後永久清除且無法復原，每筆顯示清除日期與詳情連結", () => {
    render(<InquiryList items={[item]} deleted={false} lastPurgedAt={new Date("2026-12-24T19:00:00.000Z")} />);

    expect(screen.getByRole("note")).toHaveTextContent("180 天");
    expect(screen.getByRole("note")).toHaveTextContent("無法復原");
    expect(screen.getByText("2027-06-23")).toBeVisible();
    expect(screen.getByRole("link", { name: "查看 王小明 的聯絡" })).toHaveAttribute("href", "/admin/inquiries/i1");
    expect(screen.getByText(/最近一次清除：2026-12-25 03:00/)).toBeVisible();
    expect(screen.queryByText("14 天內清除")).toBeNull();
  });

  it("即將到期的資料以文字標示；尚未清除過時說明", () => {
    render(<InquiryList items={[{ ...item, expiringSoon: true }]} deleted={false} lastPurgedAt={null} />);

    expect(screen.getByText("14 天內清除")).toBeVisible();
    expect(screen.getByText(/尚未執行過清除/)).toBeVisible();
  });

  it("沒有資料時說明，已刪除清單提供還原", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<InquiryList items={[]} deleted={false} lastPurgedAt={null} />);
    expect(screen.getByText("沒有符合條件的聯絡")).toBeVisible();

    rerender(<InquiryList items={[{ ...item, deletedAt: new Date() }]} deleted lastPurgedAt={null} />);
    await user.click(screen.getByRole("button", { name: "還原 王小明 的聯絡" }));

    expect(sent()).toEqual(["/api/admin/inquiries/i1", "PATCH", { restore: true }]);
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });
});

const detail = {
  id: "i1", name: "王小明", email: "a?body=x@example.test", typeName: "接案合作", message: "第一行\n第二行", note: null, details: [{ key: "budget", label: "每月行銷預算", value: "3–10 萬元" }],
  status: "UNREAD" as const, receivedAt: "2026-12-25 09:30", purgeDate: "2027-06-23", deleted: false, notifyStatus: "FAILED" as const,
  updatedAt: "v1",
};

describe("聯絡詳情", () => {
  it("顯示完整欄位；寄送 Email 以 mailto 開啟且不改變狀態", () => {
    render(<InquiryDetailClient inquiry={detail} notificationActive />);

    for (const text of ["i1", "王小明", "a?body=x@example.test", "接案合作", "2026-12-25 09:30", "2027-06-23"]) {
      expect(screen.getAllByText(text, { exact: false }).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole("link", { name: "寄送 Email" })).toHaveAttribute("href", "mailto:a%3Fbody%3Dx@example.test");
    expect(screen.getByText("每月行銷預算").nextElementSibling).toHaveTextContent("3–10 萬元");
    expect(screen.getByLabelText("處理狀態")).toHaveValue("UNREAD");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("標記處理中送出版本，成功後重新讀取", async () => {
    const user = userEvent.setup();
    render(<InquiryDetailClient inquiry={detail} notificationActive />);

    await user.click(screen.getByRole("button", { name: "標記處理中" }));

    expect(sent()).toEqual(["/api/admin/inquiries/i1", "PATCH", { markRead: true, updatedAt: "v1" }]);
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(screen.getByLabelText("處理狀態")).toHaveValue("READ");
    expect(screen.queryByRole("button", { name: "標記處理中" })).toBeNull();
  });

  it("儲存狀態與備註；失敗時保留輸入", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementationOnce(async () => fail(500, "系統發生錯誤，請稍後再試"));
    render(<InquiryDetailClient inquiry={detail} notificationActive />);
    await user.selectOptions(screen.getByLabelText("處理狀態"), "REPLIED");
    await user.type(screen.getByLabelText("內部備註"), "已回電");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(sent()).toEqual(["/api/admin/inquiries/i1", "PATCH", { status: "REPLIED", note: "已回電", updatedAt: "v1" }]);
    expect(await screen.findByRole("alert")).toHaveTextContent("系統發生錯誤");
    expect(screen.getByLabelText("內部備註")).toHaveValue("已回電");
    expect(screen.queryByRole("button", { name: "重新載入" })).toBeNull();
  });

  it("只送有變動的欄位，下一次儲存使用新版本", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => ok({ updatedAt: "v2" }));
    render(<InquiryDetailClient inquiry={detail} notificationActive />);
    await user.type(screen.getByLabelText("內部備註"), "甲");
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await user.selectOptions(screen.getByLabelText("處理狀態"), "DECLINED");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(sent(0)[2]).toEqual({ note: "甲", updatedAt: "v1" });
    expect(sent(1)[2]).toEqual({ status: "DECLINED", updatedAt: "v2" });
  });

  it("版本衝突時保留輸入並提示重新載入", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => fail(409, "這筆聯絡已被更新，請重新載入後再儲存"));
    render(<InquiryDetailClient inquiry={detail} notificationActive />);
    await user.type(screen.getByLabelText("內部備註"), "我的備註");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("重新載入");
    expect(screen.getByRole("button", { name: "重新載入" })).toBeVisible();
    expect(screen.getByLabelText("內部備註")).toHaveValue("我的備註");
  });

  it("重寄失敗以失敗樣式顯示，已寄出的狀態維持", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => ok({ notifyStatus: "FAILED" }));
    render(<InquiryDetailClient inquiry={{ ...detail, notifyStatus: "SENT" }} notificationActive />);

    await user.click(screen.getByRole("button", { name: "重寄通知" }));
    await user.click(screen.getByRole("button", { name: "確認重寄" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("重寄失敗");
    expect(screen.getByText("通知已寄出")).toBeVisible();
  });

  it("刪除確認顯示最後可還原日期與永久清除，取消不刪除", async () => {
    const user = userEvent.setup();
    render(<InquiryDetailClient inquiry={detail} notificationActive />);

    await user.click(screen.getByRole("button", { name: "刪除" }));
    const dialog = screen.getByRole("dialog", { name: "確認刪除聯絡" });
    expect(dialog).toHaveTextContent("2027-06-23");
    expect(dialog).toHaveTextContent("永久清除");
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "刪除" }));
    await user.click(screen.getByRole("button", { name: "確認刪除" }));
    expect(sent()).toEqual(["/api/admin/inquiries/i1", "DELETE", null]);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/admin/inquiries"));
  });

  it("封存的資料刪除被拒時顯示原因", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => fail(409, "封存的資料不能刪除，請先解除封存"));
    render(<InquiryDetailClient inquiry={{ ...detail, status: "ARCHIVED" }} notificationActive />);
    expect(screen.getByText(/須先改為其他狀態/)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "刪除" }));
    await user.click(screen.getByRole("button", { name: "確認刪除" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("解除封存");
  });

  it("通知失敗可重寄，重寄前提醒無法收回且可能重複", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => ok({ notifyStatus: "SENT" }));
    render(<InquiryDetailClient inquiry={detail} notificationActive />);
    expect(screen.getByText("通知寄送失敗")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "重寄通知" }));
    const dialog = screen.getByRole("dialog", { name: "確認重寄通知" });
    expect(dialog).toHaveTextContent("無法收回");
    expect(dialog).toHaveTextContent("重複");
    await user.click(within(dialog).getByRole("button", { name: "確認重寄" }));

    expect(sent()).toEqual(["/api/admin/inquiries/i1/notify", "POST", null]);
    expect(await screen.findByText("通知已寄出")).toBeVisible();
  });

  it("通知未啟用時不提供重寄", () => {
    render(<InquiryDetailClient inquiry={{ ...detail, notifyStatus: "DISABLED" }} notificationActive={false} />);

    expect(screen.queryByRole("button", { name: "重寄通知" })).toBeNull();
  });

  it("還原後欄位改用重新讀取的資料，下次儲存使用新版本", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async () => ok({ updatedAt: "v2" }));
    const { rerender } = render(<InquiryDetailClient inquiry={{ ...detail, deleted: true }} notificationActive />);
    await user.click(screen.getByRole("button", { name: "還原" }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());

    // router.refresh 帶回的新資料：刪除期間另一人改過狀態、備註與通知結果
    rerender(<InquiryDetailClient inquiry={{ ...detail, status: "DECLINED", note: "別人的備註", notifyStatus: "SENT", updatedAt: "v3" }} notificationActive />);

    expect(screen.getByLabelText("處理狀態")).toHaveValue("DECLINED");
    expect(screen.getByLabelText("內部備註")).toHaveValue("別人的備註");
    expect(screen.getByText("通知已寄出")).toBeVisible();
    await user.type(screen.getByLabelText("內部備註"), "！");
    await user.click(screen.getByRole("button", { name: "儲存" }));
    expect(sent(1)[2]).toEqual({ note: "別人的備註！", updatedAt: "v3" });
  });

  it("已刪除的資料只能還原", async () => {
    const user = userEvent.setup();
    render(<InquiryDetailClient inquiry={{ ...detail, deleted: true }} notificationActive />);
    expect(screen.queryByRole("button", { name: "儲存" })).toBeNull();
    expect(screen.queryByRole("button", { name: "刪除" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "還原" }));

    expect(sent()).toEqual(["/api/admin/inquiries/i1", "PATCH", { restore: true }]);
  });
});

describe("聯絡匯出", () => {
  const confirmExport = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole("button", { name: "匯出 CSV" }));
    await user.click(screen.getByRole("button", { name: "確認匯出" }));
  };

  it("匯出前提醒含個資、無法收回、不會自動清除，確認後才下載", async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    fetchMock.mockImplementation(async () => new Response("a,b", { headers: { "Content-Disposition": 'attachment; filename="inquiries-2026-12-25.csv"' } }));
    render(<InquiryExportButton query="status=UNREAD" save={save} />);

    await user.click(screen.getByRole("button", { name: "匯出 CSV" }));
    const dialog = screen.getByRole("dialog", { name: "確認匯出聯絡資料" });
    for (const text of ["個人資料", "無法收回", "不會在 180 天後自動清除"]) expect(dialog).toHaveTextContent(text);
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "確認匯出" }));

    expect(fetchMock).toHaveBeenCalledWith("/api/admin/inquiries/export?status=UNREAD");
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.anything(), "inquiries-2026-12-25.csv"));
  });

  it.each([
    ["伺服器拒絕", async () => fail(500, "無法寫入稽核紀錄，未匯出任何資料"), "無法寫入稽核紀錄"],
    ["網路中斷", async () => { throw new TypeError("network"); }, "匯出失敗"],
    ["非 JSON 錯誤頁", async () => new Response("<html>", { status: 502 }), "匯出失敗"],
  ])("%s時在畫面顯示錯誤，不下載", async (_label, respond, message) => {
    const user = userEvent.setup();
    const save = vi.fn();
    fetchMock.mockImplementation(respond);
    render(<InquiryExportButton query="" save={save} />);

    await confirmExport(user);

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(save).not.toHaveBeenCalled();
  });
});

const settings = {
  showContact: true, contactTitle: "", contactDesc: "", showContactForm: false, contactSuccessMessage: "", inquiryNotifyEnabled: false,
};

describe("合作聯絡設定", () => {
  it("顯示表單未顯示與通知未啟用的原因", () => {
    render(<InquirySettingsClient initial={settings} formReasons={["form-off", "captcha-not-configured"]}
      notificationReasons={["switch-off", "no-recipient"]} hasNotifyEmail={false} />);

    expect(screen.getByText("表單開關未開啟")).toBeVisible();
    expect(screen.getByText("尚未完成 reCAPTCHA 設定")).toBeVisible();
    expect(screen.getByText("未設定管理通知信箱")).toBeVisible();
    expect(screen.getByRole("link", { name: "到站點設定修改" })).toHaveAttribute("href", "/admin/settings");
  });

  it("沿用原有的聯絡頁值，可取消發布並清空標題和說明", async () => {
    const user = userEvent.setup();
    render(<InquirySettingsClient initial={{ ...settings, contactTitle: "聯絡", contactDesc: "來信" }}
      formReasons={[]} notificationReasons={[]} hasNotifyEmail />);
    expect(screen.getByLabelText("聯絡頁標題")).toHaveValue("聯絡");
    expect(screen.getByLabelText("聯絡頁說明")).toHaveValue("來信");
    await user.click(screen.getByLabelText("發布聯絡我頁面"));
    await user.clear(screen.getByLabelText("聯絡頁標題"));
    await user.clear(screen.getByLabelText("聯絡頁說明"));

    await user.click(screen.getByRole("button", { name: "儲存設定" }));

    expect(sent()).toEqual(["/api/admin/inquiries/settings", "PUT", { showContact: false, contactTitle: "", contactDesc: "" }]);
  });

  it("只送出變更的欄位", async () => {
    const user = userEvent.setup();
    render(<InquirySettingsClient initial={settings} formReasons={[]} notificationReasons={[]} hasNotifyEmail />);
    await user.click(screen.getByLabelText("啟用合作聯絡表單"));
    await user.type(screen.getByLabelText("送出成功訊息"), "收到了");

    await user.click(screen.getByRole("button", { name: "儲存設定" }));

    expect(sent()).toEqual(["/api/admin/inquiries/settings", "PUT", { showContactForm: true, contactSuccessMessage: "收到了" }]);
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });

  it("管理通知信箱可清空", async () => {
    const user = userEvent.setup();
    render(<InquiryNotifyEmailForm initialEmail="me@example.test" />);
    await user.clear(screen.getByLabelText("管理通知信箱"));

    await user.click(screen.getByRole("button", { name: "儲存通知信箱" }));

    expect(sent()).toEqual(["/api/admin/inquiries/settings", "PUT", { inquiryNotifyEmail: "" }]);
  });
});
