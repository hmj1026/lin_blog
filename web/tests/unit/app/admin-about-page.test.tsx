import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminAboutPage from "@/app/(admin)/admin/about/page";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { siteSettingsQueries } from "@/lib/server-queries";
import { redirect } from "next/navigation";

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn(),
}));

vi.mock("@/lib/rbac", () => ({
  roleHasPermission: vi.fn(),
  roleHasAnyPermission: vi.fn(),
}));

vi.mock("@/lib/server-queries", () => ({
  siteSettingsQueries: {
    getOrCreateDefault: vi.fn(),
  },
  pageDraftQueries: {
    get: vi.fn(async () => null),
    publicRevision: vi.fn(async () => 0),
  },
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("Redirected");
  }),
}));

vi.mock("@/components/admin/content-editor/fixed-page-editor", () => ({
  AboutEditor: ({ canPublish }: { canPublish: boolean }) => (
    <div data-testid="about-editor-form">{canPublish ? "可發布" : "僅草稿"}</div>
  ),
}));

const session = {
  user: { roleId: "role-1", email: "admin@example.com", permissions: ["admin:access", "settings:manage"] },
};

describe("Admin About Page (server gate)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(siteSettingsQueries.getOrCreateDefault).mockResolvedValue({
      aboutTitle: null,
      aboutContent: null,
      aboutAllowRawHtml: false,
      aboutShowRawHtmlToc: false,
    } as never);
  });

  it.each([[true, "可發布"], [false, "僅草稿"]])("具有草稿權限時顯示編輯器（可發布：%s）", async (canPublish, label) => {
    vi.mocked(getSession).mockResolvedValue(session as never);
    vi.mocked(roleHasAnyPermission).mockResolvedValue(true);
    vi.mocked(roleHasPermission).mockResolvedValue(canPublish);

    render(await AdminAboutPage());

    expect(screen.getByTestId("about-editor-form")).toHaveTextContent(label);
    expect(roleHasAnyPermission).toHaveBeenCalledWith("role-1", ["settings:manage", "pages:draft"]);
    expect(roleHasPermission).toHaveBeenCalledWith("role-1", "settings:manage");
  });

  it("renders access denied when both permissions were revoked without loading protected settings", async () => {
    // 模擬「已撤權但 session 仍有效」：JWT 快照仍含權限，但即時查庫回傳 false
    vi.mocked(getSession).mockResolvedValue(session as never);
    vi.mocked(roleHasAnyPermission).mockResolvedValue(false);

    render(await AdminAboutPage());

    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(siteSettingsQueries.getOrCreateDefault).not.toHaveBeenCalled();
  });

  it("redirects an unauthenticated visitor to login", async () => {
    vi.mocked(getSession).mockResolvedValue(null);

    await expect(AdminAboutPage()).rejects.toThrow("Redirected");

    expect(redirect).toHaveBeenCalledWith("/login");
  });

  it("renders access denied for a session without a roleId", async () => {
    vi.mocked(getSession).mockResolvedValue({ user: { email: "no-role@example.com" } } as never);

    render(await AdminAboutPage());

    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(siteSettingsQueries.getOrCreateDefault).not.toHaveBeenCalled();
  });
});
