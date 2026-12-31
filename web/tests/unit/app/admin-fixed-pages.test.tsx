import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import AdminFixedPagesPage from "@/app/(admin)/admin/pages/page";
import { sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";

const state = vi.hoisted(() => ({ permissions: [] as string[] }));
vi.mock("@/lib/server-queries", () => ({
  siteSettingsQueries: { getDefault: vi.fn(async () => ({ showAbout: false })) },
  sitePagesQueries: { getCollaboration: vi.fn(async () => ({ published: true })), getServices: vi.fn(async () => ({ published: false })) },
}));
vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ user: { email: "a@example.test", roleId: "r1", permissions: state.permissions } }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

const row = (name: string) => screen.getByRole("link", { name }).closest("li")!;

it("列出關於我與合作邀約，並標示各自是否公開", async () => {
  state.permissions = ["admin:access", "settings:manage"];
  render(await AdminFixedPagesPage());
  expect(screen.getByRole("link", { name: "關於我" })).toHaveAttribute("href", "/admin/about");
  expect(within(row("關於我")).getByText("前台未啟用")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "合作邀約" })).toHaveAttribute("href", "/admin/collaboration");
  expect(within(row("合作邀約")).getByText("前台已啟用")).toBeInTheDocument();
});

it("隱私權說明只能檢視：開新分頁到公開頁，並說明修改需由工程師處理", async () => {
  state.permissions = ["admin:access", "pages:draft"];
  render(await AdminFixedPagesPage());
  const link = screen.getByRole("link", { name: "隱私權說明（開新分頁）" });
  expect(link).toHaveAttribute("href", "/privacy");
  expect(link).toHaveAttribute("target", "_blank");
  expect(within(link.closest("li")!).getByText("修改需由工程師處理，後台不提供編輯")).toBeInTheDocument();
});

it("只有草稿權限時，關於我與合作邀約都可編輯", async () => {
  state.permissions = ["admin:access", "pages:draft"];
  render(await AdminFixedPagesPage());
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
  expect(screen.getByRole("link", { name: "關於我" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "合作邀約" })).toHaveAttribute("href", "/admin/collaboration");
});

it.each([[["admin:access", "posts:write"]], [["pages:draft", "settings:manage"]]])("權限 %j 不足時拒絕，且不讀取任何資料", async (permissions) => {
  state.permissions = permissions;
  render(await AdminFixedPagesPage());
  expect(screen.getByRole("heading")).toHaveTextContent("無法存取此頁面");
  expect(siteSettingsQueries.getDefault).not.toHaveBeenCalled();
});
