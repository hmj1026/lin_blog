import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import * as preview from "@/app/(preview)/admin/preview/[page]/page";
import { getSession } from "@/lib/auth";
import { roleHasAnyPermission, roleHasPermission } from "@/lib/rbac";
import { pageDraftQueries, siteAppearanceQueries, siteSettingsQueries } from "@/lib/server-queries";
import { DEFAULT_HOMEPAGE, type Homepage } from "@/modules/site-appearance/domain/homepage";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ roleHasPermission: vi.fn(), roleHasAnyPermission: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => { throw new Error("redirect"); }),
  notFound: vi.fn(() => { throw new Error("not-found"); }),
}));
vi.mock("@/lib/server-queries", () => ({
  pageDraftQueries: { get: vi.fn() },
  siteAppearanceQueries: { getLayout: vi.fn(), getHomepage: vi.fn() },
  sitePagesQueries: {
    getCollaboration: vi.fn(async () => ({ title: " ", content: "<p>公開邀約</p>", allowRawHtml: false, showRawHtmlToc: false })),
    getServices: vi.fn(async () => ({ title: "公開服務" })),
  },
  siteSettingsQueries: { getDefault: vi.fn(async () => ({ aboutTitle: "公開標題", aboutContent: "<p>公開內容</p>" })) },
}));
vi.mock("@/components/raw-html-post-frame", () => ({
  RawHtmlPostFrame: ({ navigationDisabled }: { navigationDisabled?: boolean }) => (
    <div data-testid="raw-frame">{navigationDisabled ? "導頁停用" : "導頁啟用"}</div>
  ),
}));
vi.mock("@/components/layouts", () => {
  const layout = (name: string) => ({
    Header: ({ homepage }: { homepage?: Homepage }) => <a href="/blog">{name} 導覽 {homepage?.navItems[0].label}</a>,
    Footer: ({ homepage }: { homepage?: Homepage }) => (
      <footer>{homepage?.showFooterSocial === false ? "社群關閉" : ""}<form aria-label="訂閱"><button>送出</button></form></footer>
    ),
    Home: ({ homepage }: { homepage?: Homepage }) => (
      <p>{name} 首頁 {homepage?.sections[0].title} 連結 {homepage?.sections[0].links.length}</p>
    ),
  });
  const templates = {
    contentPage: ({ kind, content }: { kind: string; content: { html: string } }) => <p>自訂內頁 {kind} {content.html}</p>,
    services: ({ page }: { page: { title: string } }) => <p>自訂服務頁 {page.title}</p>,
  };
  return { LAYOUT_COMPONENTS: { CLASSIC: layout("經典"), EDITORIAL: { ...layout("編輯風"), templates } } };
});
vi.mock("@/lib/server/storefront", () => ({
  getServicesPageView: vi.fn(async (page: { title: string }) => ({ page, featuredCase: null, contactOpen: false })),
}));

const SECRET = "草稿機密標題";
const draftHomepage = (): Homepage => {
  const homepage = structuredClone(DEFAULT_HOMEPAGE);
  homepage.sections[0].title = SECRET;
  homepage.sections[0].links = [{ label: "危險", href: "javascript:alert(1)" }];
  return homepage;
};
const record = (content: object) => ({ content, revision: 1, baseRevision: 0, restored: false, editorName: null, updatedAt: new Date() });

async function show(page: string, layout?: string) {
  render(await preview.default({ params: Promise.resolve({ page }), searchParams: Promise.resolve({ layout }) }));
}

describe("草稿預覽頁", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({ user: { email: "a@b.c", roleId: "r1" } } as never);
    vi.mocked(roleHasPermission).mockResolvedValue(true);
    vi.mocked(roleHasAnyPermission).mockResolvedValue(true);
    vi.mocked(siteAppearanceQueries.getLayout).mockResolvedValue("CLASSIC");
    vi.mocked(siteAppearanceQueries.getHomepage).mockResolvedValue(DEFAULT_HOMEPAGE);
    vi.mocked(pageDraftQueries.get).mockResolvedValue(record(draftHomepage()));
  });

  it("每次請求動態產生且不進搜尋索引", () => {
    expect(preview.dynamic).toBe("force-dynamic");
    expect(preview.metadata).toMatchObject({ robots: { index: false, follow: false }, title: "草稿預覽" });
  });

  it("未登入時導向登入頁，不讀取草稿", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    await expect(show("homepage")).rejects.toThrow("redirect");
    expect(redirect).toHaveBeenCalledWith("/login");
    expect(pageDraftQueries.get).not.toHaveBeenCalled();
  });

  it.each(["後台存取", "草稿權限"])("缺少%s時拒絕，不透露草稿內容", async (missing) => {
    vi.mocked(missing === "後台存取" ? roleHasPermission : roleHasAnyPermission).mockResolvedValue(false);
    await show("homepage");
    expect(screen.getByRole("heading", { name: "無法存取此頁面" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(SECRET);
    expect(pageDraftQueries.get).not.toHaveBeenCalled();
  });

  it("以指定的版型顯示草稿，略過不安全的連結，不改變啟用版型也不寫公開快取", async () => {
    await show("homepage", "EDITORIAL");
    expect(screen.getByText(`編輯風 首頁 ${SECRET} 連結 0`)).toBeInTheDocument();
    expect(roleHasAnyPermission).toHaveBeenCalledWith("r1", ["settings:manage", "pages:draft"]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it.each([undefined, "CLASSIC", "不存在"])("版型 %s 不使用共用首頁設定時，改用使用它的版型", async (layout) => {
    await show("homepage", layout);
    expect(screen.getByText(new RegExp(`編輯風 首頁 ${SECRET}`))).toBeInTheDocument();
  });

  it("沒有草稿時顯示公開內容", async () => {
    vi.mocked(pageDraftQueries.get).mockResolvedValue(null);
    await show("homepage");
    expect(screen.getByText(/編輯風 首頁/)).not.toHaveTextContent(SECRET);
  });

  it("關於我以啟用中的版型顯示草稿", async () => {
    vi.mocked(pageDraftQueries.get).mockResolvedValue(record({ aboutTitle: "草稿標題", aboutContent: "<p>草稿段落</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false }));
    await show("about");
    expect(screen.getByRole("heading", { name: "草稿標題" })).toBeInTheDocument();
    expect(screen.getByText("草稿段落")).toBeInTheDocument();
    expect(screen.getByText(/經典 導覽/)).toBeInTheDocument();
  });

  it.each([[true, "sr-only"], [undefined, "font-display"]])("關於我預覽依草稿的隱藏標題區設定（%s）", async (aboutHideTitle, className) => {
    vi.mocked(pageDraftQueries.get).mockResolvedValue(record({
      aboutTitle: "草稿標題", aboutContent: "<p>草稿段落</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false, aboutHideTitle,
    }));
    await show("about");
    expect(screen.getByRole("heading", { level: 1, name: "草稿標題" })).toHaveClass(className);
  });

  it("沒有隱藏欄位的舊草稿，預覽沿用目前公開的設定", async () => {
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValueOnce({ aboutHideTitle: true } as never);
    vi.mocked(pageDraftQueries.get).mockResolvedValue(record({ aboutTitle: "舊草稿", aboutContent: "", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false }));
    await show("about");
    expect(screen.getByRole("heading", { level: 1, name: "舊草稿" })).toHaveClass("sr-only");
  });

  it.each([
    ["草稿的摘要與人物圖片", { aboutExcerpt: "草稿摘要", aboutPortrait: "/images/new.png", aboutPortraitAlt: "新照片" }, "草稿摘要", "新照片"],
    ["舊草稿沒有這些欄位時，目前公開的值", {}, "公開摘要", "公開照片"],
  ])("關於我預覽顯示%s", async (_name, fields, excerpt, alt) => {
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValueOnce(
      { aboutExcerpt: "公開摘要", aboutPortrait: "/images/old.png", aboutPortraitAlt: "公開照片" } as never);
    vi.mocked(pageDraftQueries.get).mockResolvedValue(record({ aboutTitle: "草稿", aboutContent: "", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false, ...fields }));
    await show("about");
    expect(screen.getByText(excerpt)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: alt })).toBeInTheDocument();
  });

  it("原始 HTML 內容的連結在預覽中不導頁", async () => {
    vi.mocked(pageDraftQueries.get).mockResolvedValue(record({ aboutTitle: "草稿", aboutContent: "<p>原始</p>", aboutAllowRawHtml: true, aboutShowRawHtmlToc: false }));
    await show("about");
    expect(screen.getByTestId("raw-frame")).toHaveTextContent("導頁停用");
  });

  it("預覽中的連結與表單不會離開目前頁面", async () => {
    await show("homepage");
    expect(fireEvent.click(screen.getByRole("link"))).toBe(false);
    expect(fireEvent.submit(screen.getByRole("form", { name: "訂閱" }))).toBe(false);
  });

  it("頁尾依草稿的開關顯示", async () => {
    vi.mocked(pageDraftQueries.get).mockResolvedValue(record({ ...draftHomepage(), showFooterSocial: false }));
    await show("homepage");
    expect(screen.getByText("社群關閉")).toBeInTheDocument();
  });

  it("合作邀約以自己的內容顯示草稿，沒有草稿時顯示公開內容", async () => {
    vi.mocked(pageDraftQueries.get).mockResolvedValue(record({ title: "草稿邀約", content: "<p>草稿段落</p>", allowRawHtml: false, showRawHtmlToc: false, published: false }));
    await show("collaboration");
    expect(screen.getByRole("heading", { level: 1, name: "草稿邀約" })).toBeInTheDocument();
    expect(screen.getByText("草稿段落")).toBeInTheDocument();
    expect(screen.getByText(/經典 導覽/)).toBeInTheDocument();
    expect(screen.queryByText(/編輯風 首頁/)).not.toBeInTheDocument();

    cleanup();
    vi.mocked(pageDraftQueries.get).mockResolvedValue(null);
    await show("collaboration");
    expect(screen.getByRole("heading", { level: 1, name: "合作邀約" })).toBeInTheDocument();
    expect(screen.getByText("公開邀約")).toBeInTheDocument();
  });

  it.each([
    ["about", { aboutTitle: "草稿", aboutContent: "<p>草稿段落</p><script>x()</script>" }, "自訂內頁 about <p>草稿段落</p>"],
    ["collaboration", { title: "草稿邀約", content: "<p>草稿段落</p><script>x()</script>" }, "自訂內頁 collaboration <p>草稿段落</p>"],
    ["services", { title: "草稿服務" }, "自訂服務頁 草稿服務"],
  ])("版型有提供範本時，%s 預覽使用它，內文已消毒", async (page, content, expected) => {
    vi.mocked(siteAppearanceQueries.getLayout).mockResolvedValue("EDITORIAL");
    vi.mocked(pageDraftQueries.get).mockResolvedValue(record(content));
    await show(page);
    expect(screen.getByRole("main")).toHaveTextContent(expected, { normalizeWhitespace: false });
    expect(screen.getByRole("main")).not.toHaveTextContent("x()");
  });

  it("不支援的頁面回 404", async () => {
    await expect(show("contact")).rejects.toThrow("not-found");
    expect(notFound).toHaveBeenCalled();
  });
});
