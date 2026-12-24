import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ListPage from "@/app/(admin)/admin/inquiries/page";
import DetailPage from "@/app/(admin)/admin/inquiries/[id]/page";
import SettingsPage from "@/app/(admin)/admin/inquiries/settings/page";
import TypesPage from "@/app/(admin)/admin/inquiries/types/page";

const state = vi.hoisted(() => ({ permissions: [] as string[], queries: {} as Record<string, ReturnType<typeof vi.fn>> }));

vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ user: { email: "editor@example.test", roleId: "r1", permissions: state.permissions } }),
}));
vi.mock("@/lib/server-queries", () => ({ inquiryQueries: state.queries, siteSettingsQueries: state.queries }));
vi.mock("@/modules/inquiries", () => ({ toInquiryFilter: () => ({}) }));

const pages = [
  ["收件清單", () => ListPage({})],
  ["聯絡詳情", () => DetailPage({ params: Promise.resolve({ id: "i1" }) })],
  ["表單設定", () => SettingsPage()],
  ["邀約類型", () => TypesPage()],
] as const;

describe("合作聯絡後台頁的權限", () => {
  beforeEach(() => {
    for (const name of ["list", "detail", "listTypes", "lastPurgedAt", "getSettings", "notificationStatus", "getFormAvailability", "getOrCreateDefault"]) {
      state.queries[name] = vi.fn();
    }
  });

  it.each(pages)("只有編輯權限時拒絕%s，且不讀取任何資料", async (_label, page) => {
    state.permissions = ["admin:access", "posts:write", "pages:draft"];

    render(await page());

    expect(screen.getByRole("heading")).toHaveTextContent("無法存取此頁面");
    for (const query of Object.values(state.queries)) expect(query).not.toHaveBeenCalled();
  });
});
