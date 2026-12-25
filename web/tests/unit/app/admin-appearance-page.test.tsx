import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminAppearancePage from "@/app/(admin)/admin/appearance/page";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { postsQueries, siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ roleHasPermission: vi.fn(), roleHasAnyPermission: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  pageDraftQueries: { get: vi.fn(async () => null), publicRevision: vi.fn(async () => 0) },
  siteAppearanceQueries: { getLayout: vi.fn(async () => "CLASSIC"), getHomepage: vi.fn(async () => DEFAULT_HOMEPAGE) },
  postsQueries: { listAllCategories: vi.fn(async () => []), listFeaturedPostChoices: vi.fn(), listPublishedPosts: vi.fn(async () => []) },
  siteSettingsQueries: { getDefault: vi.fn(async () => null), getOrCreateDefault: vi.fn(async () => ({ showBlogLink: true, showAbout: false, showCases: false, heroTitle: "主標" })) },
}));
vi.mock("@/components/admin/navigation-switches-form", () => ({
  NavigationSwitchesForm: ({ initialSettings }: { initialSettings: object }) => (
    <div data-testid="group" data-switches={JSON.stringify(initialSettings)}>導覽開關</div>
  ),
}));
vi.mock("@/components/admin/classic-copy-form", () => ({
  ClassicCopyForm: ({ active, initialSettings }: { active: boolean; initialSettings: object }) => (
    <div data-testid="group" data-keys={Object.keys(initialSettings).length}>經典版文案{active ? "（啟用中）" : ""}</div>
  ),
}));
vi.mock("@/components/admin/layout-switcher", () => ({ LayoutSwitcher: () => <div>版型切換</div> }));
vi.mock("@/components/admin/homepage/homepage-editor", () => ({
  HomepageEditor: ({ canPublish, posts }: { canPublish: boolean; posts: Array<{ title: string }> }) => (
    <div data-testid="group">{canPublish ? "可發布" : "僅草稿"}：{posts.map(({ title }) => title).join("、")}</div>
  ),
}));

/** 依權限鍵回答即時查庫的結果。 */
function grant(...permissions: string[]) {
  vi.mocked(roleHasPermission).mockImplementation(async (_role, key) => permissions.includes(key));
  vi.mocked(roleHasAnyPermission).mockImplementation(async (_role, keys) => keys.some((key) => permissions.includes(key)));
}

describe("外觀與首頁頁面", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({ user: { email: "a@b.c", roleId: "r1" } } as never);
    vi.mocked(postsQueries.listFeaturedPostChoices).mockResolvedValue([
      { id: "1", title: "公開文章", readable: true }, { id: "2", title: "未公開的機密標題", readable: false },
    ]);
  });

  it("只有草稿權限時看不到版型切換，也看不到不可公開文章的標題", async () => {
    grant("pages:draft");
    render(await AdminAppearancePage());
    expect(screen.queryByText("版型切換")).toBeNull();
    expect(screen.getByText("僅草稿：公開文章、未公開的文章")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("機密標題");
  });

  it("可發布且可管理文章的人看得到版型切換與完整標題", async () => {
    grant("settings:manage", "posts:write");
    render(await AdminAppearancePage());
    expect(screen.getByText("版型切換")).toBeInTheDocument();
    expect(screen.getByText("可發布：公開文章、未公開的機密標題")).toBeInTheDocument();
  });

  it("只有草稿權限時看不到經典版文案與導覽開關，也不讀取站點設定全文", async () => {
    grant("pages:draft");
    render(await AdminAppearancePage());
    expect(screen.queryByText("導覽開關")).toBeNull();
    expect(screen.queryByText(/經典版文案/)).toBeNull();
    expect(siteSettingsQueries.getOrCreateDefault).not.toHaveBeenCalled();
  });

  it.each([
    ["CLASSIC", ["導覽開關", "經典版文案（啟用中）", "可發布"]],
    ["EDITORIAL", ["導覽開關", "可發布", "經典版文案"]],
    ["NOTEBOOK", ["導覽開關", "可發布", "經典版文案"]],
  ])("啟用 %s 時，目前版型用的內容排在前面", async (layout, order) => {
    grant("settings:manage");
    vi.mocked(siteAppearanceQueries.getLayout).mockResolvedValueOnce(layout as never);
    render(await AdminAppearancePage());
    const groups = screen.getAllByTestId("group").map((node) => node.textContent!.split("：")[0]);
    expect(groups).toEqual(order);
    // 只把經典版文案需要的 10 個欄位交給瀏覽器
    expect(screen.getByText(/經典版文案/)).toHaveAttribute("data-keys", "10");
    expect(JSON.parse(screen.getByText("導覽開關").getAttribute("data-switches")!))
      .toEqual({ showBlogLink: true, showAbout: false, showCases: false });
  });

  it("沒有任一權限時拒絕", async () => {
    grant();
    render(await AdminAppearancePage());
    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(postsQueries.listFeaturedPostChoices).not.toHaveBeenCalled();
  });
});
