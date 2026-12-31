import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminLayout from "@/app/(admin)/layout";
import AboutPage from "@/app/(frontend)/about/page";
import NewsletterManagePage from "@/app/(frontend)/newsletter/manage/page";
import { logger } from "@/lib/logger";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/lib/server-queries", () => ({
  siteSettingsQueries: { getDefault: vi.fn().mockRejectedValue(new Error("db unavailable")) },
  newsletterQueries: { getManagementState: vi.fn().mockRejectedValue(new Error("db unavailable")) },
}));
vi.mock("@/lib/auth", () => ({
  getSession: vi.fn().mockResolvedValue({
    user: { email: "editor@example.test", roleId: "r1", roleName: "編輯", permissions: ["admin:access"] },
  }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
  usePathname: () => "/admin",
}));

describe("頁面讀取設定失敗時沿用回退內容並留下記錄", () => {
  beforeEach(() => vi.mocked(logger.error).mockClear());

  it("關於頁回 404", async () => {
    await expect(AboutPage()).rejects.toThrow("NEXT_NOT_FOUND");

    expect(logger.error).toHaveBeenCalledWith("about.settings_load_failed", { code: "QUERY_FAILED" });
  });

  it("後台版面仍可使用，只有站名改用預設文字", async () => {
    render(await AdminLayout({ children: <p>後台內容</p> }));

    expect(screen.getByText("後台內容")).toBeInTheDocument();
    expect(screen.getByText("後台")).toBeInTheDocument();
    expect(logger.error).toHaveBeenCalledWith("admin.layout.settings_load_failed", { code: "QUERY_FAILED" });
  });

  it("電子報管理頁停用重新申請", async () => {
    render(await NewsletterManagePage());

    expect(screen.getByRole("heading", { name: "管理你的訂閱" })).toBeInTheDocument();
    expect(logger.error).toHaveBeenCalledWith("newsletter.management_state_failed", { code: "QUERY_FAILED" });
  });
});
