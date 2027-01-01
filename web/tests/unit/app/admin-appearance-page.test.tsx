import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AdminAppearancePage from "@/app/(admin)/admin/appearance/page";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { adminToolQueries, pageDraftQueries, postsQueries,siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { DEFAULT_HOMEPAGE, type Homepage } from "@/modules/site-appearance/domain/homepage";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ roleHasPermission: vi.fn(), roleHasAnyPermission: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  adminToolQueries: { listNames: vi.fn(async () => []) },
  pageDraftQueries: { get: vi.fn(async () => null), publicRevision: vi.fn(async () => 0) },
  siteAppearanceQueries: {
    getLayoutContent: vi.fn(async () => ({ layout: "CLASSIC", arrangements: {}, sectionExtras: {}, placements: {} })),
    getHomepage: vi.fn(async () => DEFAULT_HOMEPAGE),
  },
  sitePagesQueries: { listOpenServices: vi.fn(async () => []) },
  mediaQueries: { getUploadById: vi.fn(async (id: string) => (id === "gone" ? { deletedAt: new Date() } : { deletedAt: null })) },
  postsQueries: { listAllCategories: vi.fn(async () => []), listFeaturedPostChoices: vi.fn(), listPublishedPosts: vi.fn(async () => []) },
  siteSettingsQueries: { getDefault: vi.fn(async () => null), getOrCreateDefault: vi.fn(async () => ({ showBlogLink: true, showAbout: false, showCases: false, heroTitle: "主標" })) },
}));
vi.mock("@/components/admin/classic-copy-form", () => ({
  ClassicCopyForm: ({ active, initialSettings }: { active: boolean; initialSettings: object }) => (
    <div data-testid="group" data-keys={Object.keys(initialSettings).length}>經典版文案{active ? "（啟用中）" : ""}</div>
  ),
}));
const editorProps = vi.hoisted(() => ({ last: {} as object }));
vi.mock("@/components/admin/homepage/homepage-editor", () => ({
  HomepageEditor: (props: {
    canPublish: boolean; posts: Array<{ title: string }>; initial: Homepage; draft: { content: Homepage } | null;
    classic: React.ReactNode;
  }) => {
    editorProps.last = props;
    const { canPublish, posts, initial, draft, classic } = props;
    return (
      <>
        <div data-testid="group" data-initial={switchesOf(initial)} data-draft={draft ? switchesOf(draft.content) : undefined}>{canPublish ? "可發布" : "僅草稿"}：{posts.map(({ title }) => title).join("、")}</div>
        {classic}
      </>
    );
  },
}));

const switchesOf = ({ showBlogLink, showAbout, showCases }: Homepage) => [showBlogLink, showAbout, showCases].join();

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

  it("只有草稿權限時看不到不可公開文章的標題", async () => {
    grant("pages:draft");
    render(await AdminAppearancePage());
    expect(screen.getByText("僅草稿：公開文章、未公開的文章")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("機密標題");
  });

  it("可發布且可管理文章的人看得到完整標題", async () => {
    grant("settings:manage", "posts:write");
    render(await AdminAppearancePage());
    expect(screen.getByText("可發布：公開文章、未公開的機密標題")).toBeInTheDocument();
  });

  it.each([[["pages:draft"], false], [["pages:draft", "posts:write"], true]])("權限 %j 時以 %s 讀取可挑選的工具名稱", async (permissions, canReadUnpublished) => {
    grant(...permissions);
    const tools = [{ id: "a", published: true, name: "公開名稱" }];
    vi.mocked(adminToolQueries.listNames).mockResolvedValueOnce(tools);
    render(await AdminAppearancePage());
    expect(adminToolQueries.listNames).toHaveBeenCalledWith(canReadUnpublished);
    expect(editorProps.last).toMatchObject({ tools });
  });

  it("依網址開啟頁籤，並標出草稿中媒體庫已刪除的版面圖片", async () => {
    grant("settings:manage");
    const image = (src: string) => ({ image: src, alt: "圖", focus: { x: 50, y: 50 } });
    vi.mocked(pageDraftQueries.get).mockResolvedValueOnce({
      content: { ...DEFAULT_HOMEPAGE, placements: { life: image("/api/files/gone"), cta: image("/api/files/here") } },
      revision: 1, editorName: null, updatedAt: new Date(),
    } as never);
    render(await AdminAppearancePage({ searchParams: Promise.resolve({ tab: "images" }) }));
    expect(editorProps.last).toMatchObject({ initialTab: "images", missingImages: ["/api/files/gone"] });
  });

  it("只有草稿權限時看不到經典版文案，也不讀取站點設定全文", async () => {
    grant("pages:draft");
    render(await AdminAppearancePage());
    expect(screen.queryByText(/經典版文案/)).toBeNull();
    expect(siteSettingsQueries.getOrCreateDefault).not.toHaveBeenCalled();
  });

  it.each([["CLASSIC", "經典版文案（啟用中）"], ["EDITORIAL", "經典版文案"]])("啟用 %s 時標示經典版文案是否啟用中", async (layout, label) => {
    grant("settings:manage");
    vi.mocked(siteAppearanceQueries.getLayoutContent).mockResolvedValueOnce({ layout } as never);
    render(await AdminAppearancePage());
    // 只把經典版文案需要的 10 個欄位交給瀏覽器
    expect(screen.getByText(label)).toHaveAttribute("data-keys", "10");
  });

  it("編輯器帶入公開的開關；草稿有值時以草稿為準，舊草稿沿用公開的值", async () => {
    grant("settings:manage");
    vi.mocked(pageDraftQueries.get).mockResolvedValueOnce({
      content: { ...DEFAULT_HOMEPAGE, showAbout: true }, revision: 1, editorName: null, updatedAt: new Date(),
    } as never);
    render(await AdminAppearancePage());
    const editor = screen.getByText(/^可發布/);
    expect(editor).toHaveAttribute("data-initial", "true,false,false");
    expect(editor).toHaveAttribute("data-draft", "true,true,false");
  });

  it("沒有任一權限時拒絕", async () => {
    grant();
    render(await AdminAppearancePage());
    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(postsQueries.listFeaturedPostChoices).not.toHaveBeenCalled();
  });
});
