import { beforeEach, describe, expect, it, vi } from "vitest";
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
  createdAt: new Date(2026, 11, 25, 9, 30), expiresAt: new Date(2027, 5, 23, 9, 30), deletedAt: null, expiringSoon: false,
};

describe("聯絡清單", () => {
  it("說明 180 天後永久清除且無法復原，每筆顯示清除日期與詳情連結", () => {
    render(<InquiryList items={[item]} deleted={false} lastPurgedAt={new Date(2026, 11, 25, 3, 0)} />);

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
  id: "i1", name: "王小明", email: "a?body=x@example.test", typeName: "接案合作", message: "第一行\n第二行", note: null,
  status: "UNREAD" as const, receivedAt: "2026-12-25 09:30", purgeDate: "2027-06-23", deleted: false, notifyStatus: "FAILED" as const,
};

describe("聯絡詳情", () => {
  it("顯示完整欄位；寄送 Email 以 mailto 開啟且不改變狀態", () => {
    render(<InquiryDetailClient inquiry={detail} notificationActive />);

    for (const text of ["i1", "王小明", "a?body=x@example.test", "接案合作", "2026-12-25 09:30", "2027-06-23"]) {
      expect(screen.getAllByText(text, { exact: false }).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole("link", { name: "寄送 Email" })).toHaveAttribute("href", "mailto:a%3Fbody%3Dx@example.test");
    expect(screen.getByLabelText("處理狀態")).toHaveValue("UNREAD");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("標記已讀只送出狀態，成功後重新讀取", async () => {
    const user = userEvent.setup();
    render(<InquiryDetailClient inquiry={detail} notificationActive />);

    await user.click(screen.getByRole("button", { name: "標記已讀" }));

    expect(sent()).toEqual(["/api/admin/inquiries/i1", "PATCH", { status: "READ" }]);
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(screen.getByLabelText("處理狀態")).toHaveValue("READ");
    expect(screen.queryByRole("button", { name: "標記已讀" })).toBeNull();
  });

  it("儲存狀態與備註；失敗時保留輸入", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementationOnce(async () => fail(500, "系統發生錯誤，請稍後再試"));
    render(<InquiryDetailClient inquiry={detail} notificationActive />);
    await user.selectOptions(screen.getByLabelText("處理狀態"), "REPLIED");
    await user.type(screen.getByLabelText("內部備註"), "已回電");

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(sent()).toEqual(["/api/admin/inquiries/i1", "PATCH", { status: "REPLIED", note: "已回電" }]);
    expect(await screen.findByRole("alert")).toHaveTextContent("系統發生錯誤");
    expect(screen.getByLabelText("內部備註")).toHaveValue("已回電");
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
  it("匯出前提醒含個資、無法收回、不會自動清除，確認後才下載", async () => {
    const user = userEvent.setup();
    const download = vi.fn();
    render(<InquiryExportButton query="status=UNREAD" download={download} />);

    await user.click(screen.getByRole("button", { name: "匯出 CSV" }));
    const dialog = screen.getByRole("dialog", { name: "確認匯出聯絡資料" });
    for (const text of ["個人資料", "無法收回", "不會在 180 天後自動清除"]) expect(dialog).toHaveTextContent(text);
    expect(download).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "確認匯出" }));

    expect(download).toHaveBeenCalledWith("/api/admin/inquiries/export?status=UNREAD");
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
