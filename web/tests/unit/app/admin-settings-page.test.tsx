import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminSettingsPage from "@/app/(admin)/admin/settings/page";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  site: vi.fn(async () => ({})),
  inquiry: vi.fn(async () => ({ inquiryNotifyEmail: "owner@example.test" })),
}));

vi.mock("@/lib/auth", () => ({
  getSession: async () => ({ user: { email: "admin@example.test", roleId: "r1", permissions: state.permissions } }),
}));
vi.mock("@/lib/rbac", async (original) => ({
  ...(await original<typeof import("@/lib/rbac")>()),
  roleHasPermission: async (_role: string, permission: string) => state.permissions.includes(permission),
}));
vi.mock("@/lib/server-queries", () => ({
  siteSettingsQueries: { getOrCreateDefault: state.site },
  inquiryQueries: { getSettings: state.inquiry },
}));
vi.mock("@/components/admin/site-settings-form", () => ({
  SiteSettingsForm: ({ canUpload }: { canUpload: boolean }) => <div data-testid="form" data-upload={String(canUpload)} />,
}));
vi.mock("@/components/admin/inquiry-notify-email-form", () => ({
  InquiryNotifyEmailForm: ({ initialEmail }: { initialEmail: string }) => <div>{initialEmail}</div>,
}));

vi.mock("@/components/admin/settings-module-links", () => ({
  SettingsModuleLinks: ({ permissions }: { permissions: string[] }) => <div data-testid="links" data-count={permissions.length} />,
}));

describe("站點設定頁權限", () => {
  beforeEach(() => vi.clearAllMocks());

  it("有 settings:manage 但沒有 admin:access 時拒絕，不讀取通知信箱", async () => {
    state.permissions = ["settings:manage"];

    render(await AdminSettingsPage());

    expect(screen.getByRole("heading")).toHaveTextContent("無法存取此頁面");
    expect(state.inquiry).not.toHaveBeenCalled();
    expect(state.site).not.toHaveBeenCalled();
  });

  it.each([[["uploads:write"], "true"], [[], "false"]])("兩項權限齊備時顯示；上傳權限 %j", async (extra, canUpload) => {
    state.permissions = ["admin:access", "settings:manage", ...extra];

    render(await AdminSettingsPage());

    expect(screen.getByText("owner@example.test")).toBeVisible();
    expect(screen.getByTestId("form")).toHaveAttribute("data-upload", canUpload);
    expect(screen.getByTestId("links")).toHaveAttribute("data-count", String(state.permissions.length));
  });
});
