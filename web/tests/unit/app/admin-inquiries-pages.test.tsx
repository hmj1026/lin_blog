import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ListPage from "@/app/(admin)/admin/inquiries/page";
import DetailPage from "@/app/(admin)/admin/inquiries/[id]/page";
import SettingsPage from "@/app/(admin)/admin/inquiries/settings/page";
import TypesPage from "@/app/(admin)/admin/inquiries/types/page";
import { UnreadInquiriesProvider } from "@/components/admin/unread-inquiries";
import { logger } from "@/lib/logger";

const refresh = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ permissions: [] as string[], queries: {} as Record<string, ReturnType<typeof vi.fn>> }));

vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ user: { email: "editor@example.test", roleId: "r1", permissions: state.permissions } }),
}));
vi.mock("@/lib/server-queries", () => ({ inquiryQueries: state.queries, siteSettingsQueries: state.queries }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), notFound: vi.fn(), useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("@/modules/inquiries", async () => ({ toInquiryFilter: (await import("@/modules/inquiries/application/handling")).toInquiryFilter }));

const pages = [
  ["收件清單", () => ListPage({})],
  ["聯絡詳情", () => DetailPage({ params: Promise.resolve({ id: "i1" }) })],
  ["表單設定", () => SettingsPage()],
  ["邀約類型", () => TypesPage()],
] as const;

describe("合作聯絡後台頁的權限", () => {
  beforeEach(() => {
    for (const name of ["list", "unreadCount", "detail", "listTypes", "lastPurgedAt", "getSettings", "notificationStatus", "getFormAvailability", "getOrCreateDefault"]) {
      state.queries[name] = vi.fn();
    }
  });

  it.each(pages)("有功能權限但沒有 admin:access 時拒絕%s", async (_label, page) => {
    state.permissions = ["inquiries:manage", "settings:manage"];

    render(await page());

    expect(screen.getByRole("heading")).toHaveTextContent("無法存取此頁面");
    for (const query of Object.values(state.queries)) expect(query).not.toHaveBeenCalled();
  });

  it("清單分頁連結保留狀態、類型與已刪除的篩選", async () => {
    state.permissions = ["admin:access", "inquiries:manage"];
    state.queries.list.mockResolvedValue({ items: [], total: 45, page: 2, totalPages: 3 });
    state.queries.listTypes.mockResolvedValue([]);
    state.queries.lastPurgedAt.mockResolvedValue(null);
    state.queries.unreadCount.mockResolvedValue(0);

    render(await ListPage({ searchParams: Promise.resolve({ status: "READ", type: "t1", deleted: "1", page: "2" }) }));

    const target = (name: string) => Object.fromEntries(new URL(screen.getByRole("link", { name }).getAttribute("href")!, "http://x").searchParams);
    expect(target("上一頁")).toEqual({ status: "READ", type: "t1", deleted: "1", page: "1" });
    expect(target("下一頁")).toEqual({ status: "READ", type: "t1", deleted: "1", page: "3" });
    expect(state.queries.list).toHaveBeenCalledWith({ status: "READ", typeId: "t1", deleted: true, page: 2 });
  });

  it("只有未讀筆數讀取失敗時，清單照常顯示、留下記錄且不重新整理", async () => {
    state.permissions = ["admin:access", "inquiries:manage"];
    state.queries.list.mockResolvedValue({ items: [], total: 7, page: 1, totalPages: 1 });
    state.queries.listTypes.mockResolvedValue([]);
    state.queries.lastPurgedAt.mockResolvedValue(null);
    state.queries.unreadCount.mockRejectedValue(new Error("db unavailable"));

    render(<UnreadInquiriesProvider count={3}>{await ListPage({})}</UnreadInquiriesProvider>);

    expect(screen.getByText("符合條件：7 筆")).toBeInTheDocument();
    expect(logger.error).toHaveBeenCalledWith("admin.unread_count_failed", { code: "QUERY_FAILED" });
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each(pages)("只有編輯權限時拒絕%s，且不讀取任何資料", async (_label, page) => {
    state.permissions = ["admin:access", "posts:write", "pages:draft"];

    render(await page());

    expect(screen.getByRole("heading")).toHaveTextContent("無法存取此頁面");
    for (const query of Object.values(state.queries)) expect(query).not.toHaveBeenCalled();
  });
});
