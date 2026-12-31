import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import AdminLayout from "@/app/(admin)/layout";
import { logger } from "@/lib/logger";
import { inquiryQueries } from "@/lib/server-queries";

const state = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/lib/server-queries", () => ({
  siteSettingsQueries: { getDefault: vi.fn(async () => ({ siteName: "行銷靈感誌" })) },
  inquiryQueries: { unreadCount: vi.fn(async () => 3) },
}));
vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ user: { email: "a@example.test", roleId: "r1", roleName: "角色", permissions: state.permissions } }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), usePathname: () => "/admin" }));

const renderLayout = async () => render(await AdminLayout({ children: <p>後台內容</p> }));
const menu = () => within(screen.getByRole("navigation", { name: "後台功能" }));

beforeEach(() => vi.clearAllMocks());

it("可處理聯絡的人看到未讀筆數，且名稱說明數字的意思", async () => {
  state.permissions = ["admin:access", "inquiries:manage"];
  await renderLayout();
  expect(menu().getByRole("link", { name: /^聯絡與名單\s*3\s*筆未讀$/ })).toHaveAttribute("href", "/admin/inquiries");
});

it("沒有 inquiries:manage 時不查詢也不顯示未讀筆數", async () => {
  state.permissions = ["admin:access", "subscribers:view", "settings:manage"];
  await renderLayout();
  expect(inquiryQueries.unreadCount).not.toHaveBeenCalled();
  expect(menu().getByRole("link", { name: "聯絡與名單" })).toBeInTheDocument();
});

it("未讀筆數讀取失敗時只記錄，版面照常使用", async () => {
  state.permissions = ["admin:access", "inquiries:manage"];
  vi.mocked(inquiryQueries.unreadCount).mockRejectedValueOnce(new Error("db unavailable"));
  await renderLayout();
  expect(menu().getByRole("link", { name: "聯絡與名單" })).toBeInTheDocument();
  expect(screen.getByText("行銷靈感誌")).toBeInTheDocument();
  expect(screen.getByText("後台內容")).toBeInTheDocument();
  expect(logger.error).toHaveBeenCalledWith("admin.unread_count_failed", { code: "QUERY_FAILED" });
});

it("只有統計權限時，可由儀表板的頁籤進入流量分析，看不到內容管理", async () => {
  state.permissions = ["admin:access", "analytics:view"];
  await renderLayout();
  const tabs = within(screen.getByRole("navigation", { name: "儀表板" }));
  expect(tabs.getByRole("link", { name: "總覽" })).toHaveAttribute("aria-current", "page");
  expect(tabs.getByRole("link", { name: "流量分析" })).toHaveAttribute("href", "/admin/analytics");
  expect(menu().getAllByRole("link").map((link) => link.textContent)).toEqual(["儀表板"]);
});
