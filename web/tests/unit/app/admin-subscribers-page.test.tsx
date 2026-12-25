import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminSubscribersPage from "@/app/(admin)/admin/subscribers/page";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { newsletterQueries, siteSettingsQueries } from "@/lib/server-queries";
vi.mock("@/components/admin/newsletter-settings-client", () => ({
  NewsletterSettingsClient: ({ canConfigure }: { canConfigure: boolean }) => <div data-testid="newsletter-settings" data-configure={String(canConfigure)} />,
}));

vi.mock("@/lib/auth", () => ({
  getSession: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  redirect: vi.fn(() => {
    throw new Error("Redirected");
  }),
}));

vi.mock("@/components/admin/newsletter-subscription-list-client", () => ({
  NewsletterSubscriptionListClient: (props: unknown) => <div data-testid="newsletter-subscription-list-client" data-props={JSON.stringify(props)}>訂閱關係清單</div>,
}));

vi.mock("@/lib/server-queries", () => ({
  newsletterQueries: {
    listSubscriptions: vi.fn(),
    countSubscriptionsByStatus: vi.fn(),
    countSubscriberGrowth: vi.fn(),
    getAdministrationStatus: vi.fn(async () => null),
    getDeliveryStatus: vi.fn(async () => ({ counts: {}, worker: null })),
    listRecoveryItems: vi.fn(async () => []),
  },
  siteSettingsQueries: {
    getNewsletterSettings: vi.fn(async () => ({ showNewsletter: true, newsletterEmailEnabled: false, newsletterRetentionDays: 120 })),
  },
}));

const authorizedSession = {
  user: { roleId: "admin", email: "admin@example.com", permissions: ["admin:access", "subscribers:view"] },
};
const editorSession = {
  user: { roleId: "editor", email: "editor@example.com", permissions: ["admin:access", "posts:write"] },
};

describe("後台訂閱關係頁面的伺服器端權限檢查", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (newsletterQueries.listSubscriptions as any).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
    (newsletterQueries.countSubscriptionsByStatus as any).mockResolvedValue({ PENDING: 1, CONFIRMED: 2, UNSUBSCRIBED: 3 });
    (newsletterQueries.countSubscriberGrowth as any).mockResolvedValue({ last7Days: 2, last30Days: 5 });
  });

  it("有權限的 ADMIN 可查看訂閱關係清單", async () => {
    (getSession as any).mockResolvedValue(authorizedSession);

    const ui = await AdminSubscribersPage({});
    render(ui);

    expect(screen.getByTestId("newsletter-subscription-list-client")).toBeInTheDocument();
    expect(screen.getByTestId("newsletter-settings")).toHaveAttribute("data-configure", "false");
    expect(screen.getByRole("note")).toHaveTextContent(/寄信開啟時的新申請保存 30 天，寄信關閉時最長保存 120 天/);
    expect(siteSettingsQueries.getNewsletterSettings).toHaveBeenCalledTimes(1);
    expect(newsletterQueries.getDeliveryStatus).toHaveBeenCalledTimes(1);
    expect(newsletterQueries.getAdministrationStatus).toHaveBeenCalledTimes(1);
    expect(newsletterQueries.listRecoveryItems).toHaveBeenCalledTimes(1);
  });

  it("從 URL 正規化搜尋與分頁並在伺服器查詢資料", async () => {
    (getSession as any).mockResolvedValue(authorizedSession);

    await AdminSubscribersPage({
      searchParams: Promise.resolve({ q: " reader ", page: "2", pageSize: "10", status: "PENDING" }),
    });

    expect(newsletterQueries.listSubscriptions).toHaveBeenCalledWith({
      search: "reader",
      page: 2,
      pageSize: 10,
      status: "PENDING",
    });
    expect(newsletterQueries.countSubscriptionsByStatus).toHaveBeenCalled();
    expect(newsletterQueries.countSubscriberGrowth).toHaveBeenCalled();
  });

  it("缺少或非法 status 時預設查詢 CONFIRMED", async () => {
    (getSession as any).mockResolvedValue(authorizedSession);

    await AdminSubscribersPage({ searchParams: Promise.resolve({ status: "UNKNOWN" }) });

    expect(newsletterQueries.listSubscriptions).toHaveBeenCalledWith(expect.objectContaining({ status: "CONFIRMED" }));
  });

  it.each([
    [[], false, false],
    [["exports:download"], true, false],
    [["subscribers:configure"], false, true],
  ])("匯出與刪除入口依權限（%j）提供", async (extra, canExport, canErase) => {
    (getSession as any).mockResolvedValue({ user: { ...authorizedSession.user, permissions: [...authorizedSession.user.permissions, ...extra] } });

    render(await AdminSubscribersPage({}));

    expect(screen.getByRole("heading", { level: 1, name: "電子報" })).toBeInTheDocument();
    const props = JSON.parse(screen.getByTestId("newsletter-subscription-list-client").getAttribute("data-props")!);
    expect(props).toMatchObject({ canExport, canErase });
  });

  it("有名單權限但沒有後台存取權限時不讀取任何資料", async () => {
    (getSession as any).mockResolvedValue({ user: { ...authorizedSession.user, permissions: ["subscribers:view"] } });

    render(await AdminSubscribersPage({}));

    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(newsletterQueries.listSubscriptions).not.toHaveBeenCalled();
  });

  it("EDITOR 看到拒絕存取提示且看不到訂閱關係資料", async () => {
    (getSession as any).mockResolvedValue(editorSession);

    const ui = await AdminSubscribersPage({});
    render(ui);

    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(screen.queryByTestId("newsletter-subscription-list-client")).not.toBeInTheDocument();
  });

  it("redirects an unauthenticated visitor to login", async () => {
    (getSession as any).mockResolvedValue(null);

    await expect(AdminSubscribersPage({})).rejects.toThrow("Redirected");

    expect(redirect).toHaveBeenCalledWith("/login");
  });
});
