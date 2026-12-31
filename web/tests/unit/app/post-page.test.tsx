import CasePage from "@/app/(frontend)/cases/[slug]/page";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import PostPage, { generateMetadata, generateStaticParams } from "@/app/(frontend)/blog/[slug]/page";
import { postsQueries, discoveryQueries, siteSettingsQueries } from "@/lib/server-queries";
import { getSession } from "@/lib/auth";
import { cookies, draftMode } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getActiveLayout } from "@/lib/server/storefront";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));
vi.mock("@/modules/security-admin", () => ({ securityAdminUseCases: {} }));
vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    getReadablePostBySlug: vi.fn(),
    getPreviewPost: vi.fn(),
    getPostBySlug: vi.fn(),
    listRelatedPublishedPosts: vi.fn(),
    listSameCategoryPosts: vi.fn(async () => []),
  },
  siteSettingsQueries: {
    getDefault: vi.fn(),
  },
  discoveryQueries: {
    searchPublicPosts: vi.fn(),
    listPopularPosts: vi.fn(),
    listLatestPosts: vi.fn(),
  },
}));

vi.mock("@/lib/server/storefront", () => ({
  getActiveLayout: vi.fn(async () => ({ layout: "CLASSIC" })),
  getPublishedPages: async () => ({ blog: true, about: false, cases: true, collaboration: false, contact: false }),
}));

vi.mock("next/headers", () => ({
  draftMode: vi.fn(),
  cookies: vi.fn(),
}));

vi.mock("@/lib/content-pipeline", () => ({
  prepareForRender: (html: string, mode: boolean) =>
    mode
      ? { html: `Raw: ${html}`, tocItems: [], strategy: "iframe" }
      : { html: `Sanitized: ${html}`, tocItems: [], strategy: "inline" },
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: any) => <a href={href}>{children}</a>,
}));

vi.mock("next/image", () => ({
  default: ({ priority, unoptimized, fill, quality, blurDataURL, placeholder, loader, ...rest }: any) => 
    <img {...rest} />,
}));

// Mock components
vi.mock("@/components/author-chip", () => ({
  AuthorChip: () => <div>AuthorChip</div>,
}));
vi.mock("@/components/reading-progress", () => ({
  ReadingProgress: () => <div>ReadingProgress</div>,
}));
vi.mock("@/components/post-view-tracker", () => ({
  PostViewTracker: () => <div>PostViewTracker</div>,
}));
vi.mock("@/components/share-buttons", () => ({
  ShareButtons: () => <div>ShareButtons</div>,
}));
vi.mock("@/components/toc", () => ({
  Toc: () => <div>Toc</div>,
}));
vi.mock("@/components/newsletter-form", () => ({
  NewsletterForm: () => <div>NewsletterForm</div>,
}));
vi.mock("@/components/post-card", () => ({
  PostCard: () => <div>PostCard</div>,
}));
vi.mock("@/components/raw-html-post-frame", () => ({
  RawHtmlPostFrame: ({ html }: any) => <div data-testid="raw-html-frame">{html}</div>,
}));
vi.mock("@/components/discovery/streamed-post-discovery-panel", () => ({
  // async server component 無法在 RTL client render 中執行，改以同步替身驗證 variant 佈線
  StreamedPostDiscoveryPanel: ({ variant }: any) => <div data-testid={`discovery-panel-${variant}`} />,
}));

const mockPost = {
  slug: "test-post",
  title: "Test Post",
  content: "<p>Content</p>",
  publishedAt: new Date(),
  status: "PUBLISHED",
  hero: "/image.jpg",
  categories: [{name: "Tech"}],
  tags: [{name: "React"}],
  author: { name: "Author" },
  readingTime: 5,
};

describe("Post Page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (postsQueries.getReadablePostBySlug as any).mockResolvedValue(mockPost);
    (postsQueries.listRelatedPublishedPosts as any).mockResolvedValue([]);
    (discoveryQueries.listPopularPosts as any).mockResolvedValue({ ok: true, items: [] });
    (discoveryQueries.listLatestPosts as any).mockResolvedValue({ ok: true, items: [] });
    (draftMode as any).mockResolvedValue({ isEnabled: false, enable: vi.fn(), disable: vi.fn() });
  });

  it.each([
    ["CASE", PostPage, "/cases/test-post"],
    ["ARTICLE", CasePage, "/blog/test-post"],
  ] as const)("可讀的 %s 暫時轉址到正確頁面", async (type, page, url) => {
    vi.mocked(postsQueries.getReadablePostBySlug, { partial: true }).mockResolvedValueOnce({ slug: mockPost.slug, type });
    await page({ params: Promise.resolve({ slug: mockPost.slug }) });
    expect(redirect).toHaveBeenCalledWith(url);
  });

  it.each([["ARTICLE", "/blog/test-post"], ["CASE", "/cases/test-post"]])("%s 的標準網址與分享網址一致，空白設定使用原文與封面", async (type, path) => {
    vi.mocked(postsQueries.getPostBySlug).mockResolvedValueOnce({
      ...mockPost, type, seoTitle: " ", seoDescription: " ", ogImage: " ", excerpt: "摘要", coverImage: "/cover.jpg",
    } as never);
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: mockPost.slug }) });
    expect(metadata.alternates?.canonical).toBe(metadata.openGraph?.url);
    expect(metadata.alternates?.canonical?.endsWith(path)).toBe(true);
    expect(metadata.openGraph).toMatchObject({ title: mockPost.title, description: "摘要", images: [{ url: "/cover.jpg" }] });
  });

  it("文章不存在時不輸出標準網址", async () => {
    vi.mocked(postsQueries.getPostBySlug).mockResolvedValueOnce(null);
    expect(await generateMetadata({ params: Promise.resolve({ slug: "missing" }) })).not.toHaveProperty("alternates");
  });

  it("案例內頁與文章路由的分享資訊都使用案例網址，不查延伸閱讀", async () => {
    const post = { ...mockPost, type: "CASE" };
    const params = Promise.resolve({ slug: mockPost.slug });
    (postsQueries.getReadablePostBySlug as ReturnType<typeof vi.fn>).mockResolvedValueOnce(post);
    (postsQueries.getPostBySlug as ReturnType<typeof vi.fn>).mockResolvedValueOnce(post);
    const { container } = render(await CasePage({ params }));
    expect(postsQueries.listRelatedPublishedPosts).not.toHaveBeenCalled();
    expect(container.querySelector('script[type="application/ld+json"]')?.textContent).toContain("/cases/test-post");
    expect((await generateMetadata({ params })).openGraph?.url).toContain("/cases/test-post");
  });

  it.each([false, true])("案例的標籤不帶連結（原始 HTML 模式：%s）", async (allowRawHtml) => {
    vi.mocked(postsQueries.getReadablePostBySlug).mockResolvedValueOnce({ ...mockPost, type: "CASE", allowRawHtml } as never);

    render(await CasePage({ params: Promise.resolve({ slug: mockPost.slug }) }));

    expect(screen.getByText("#React")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "#React" })).toBeNull();
  });

  it("案例頁關閉時，草稿預覽仍帶案例標題；訪客不帶", async () => {
    const post = { ...mockPost, type: "CASE" };
    vi.mocked(postsQueries.getPostBySlug).mockResolvedValue(post as never);
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ showCases: false } as never);
    const params = Promise.resolve({ slug: mockPost.slug });

    expect((await generateMetadata({ params })).title).toBe("文章不存在");

    vi.mocked(draftMode).mockResolvedValue({ isEnabled: true, enable: vi.fn(), disable: vi.fn() } as never);
    vi.mocked(cookies).mockResolvedValue({ get: () => ({ value: "1" }) } as never);
    vi.mocked(getSession).mockResolvedValue({ user: { permissions: ["admin:access", "posts:write"] } } as never);
    expect((await generateMetadata({ params })).title).toContain("Test Post");
    vi.mocked(siteSettingsQueries.getDefault).mockReset();
    vi.mocked(postsQueries.getPostBySlug).mockReset();
  });

  it.each([PostPage, CasePage])("未授權的草稿網址回傳找不到，不轉址", async page => {
    vi.mocked(postsQueries.getReadablePostBySlug).mockResolvedValueOnce(null);
    await page({ params: Promise.resolve({ slug: mockPost.slug }) });
    expect(notFound).toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each([["CLASSIC", false], ["V9", true]] as const)("%s 版型的文末文章只查一種來源", async (layout, sameCategory) => {
    vi.mocked(getActiveLayout).mockResolvedValue({ layout } as never);
    await PostPage({ params: Promise.resolve({ slug: mockPost.slug }) });
    expect(vi.mocked(postsQueries.listSameCategoryPosts).mock.calls).toEqual(sameCategory ? [[{ post: mockPost, take: 3 }]] : []);
    expect(postsQueries.listRelatedPublishedPosts).toHaveBeenCalledTimes(sameCategory ? 0 : 1);
    vi.mocked(getActiveLayout).mockResolvedValue({ layout: "CLASSIC" } as never);
  });

  it("不在 build 預先產生任何文章網址", async () => {
    expect(await generateStaticParams()).toEqual([]);
  });

  it.each([
    ["頁面本體", () => PostPage({ params: Promise.resolve({ slug: "test-post" }) })],
    ["metadata", () => generateMetadata({ params: Promise.resolve({ slug: "test-post" }) })],
  ])("%s的設定讀取失敗時拋錯，不快取回退內容", async (_name, render) => {
    (postsQueries.getPostBySlug as any).mockResolvedValue(mockPost);
    (siteSettingsQueries.getDefault as any).mockRejectedValueOnce(new Error("db down"));

    await expect(render()).rejects.toThrow("db down");
  });

  it.each([["山景", "山景"], [null, "Test Post"]])("封面使用替代文字 %j，留空時為標題", async (coverImageAlt, expected) => {
    (postsQueries.getReadablePostBySlug as any).mockResolvedValue({ ...mockPost, coverImage: "/images/a.png", coverImageAlt });

    render(await PostPage({ params: Promise.resolve({ slug: "test-post" }) }));

    expect(screen.getByRole("img", { name: expected })).toHaveAttribute("src", "/images/a.png");
  });

  it("renders post content", async () => {
    const params = Promise.resolve({ slug: "test-post" });
    const ui = await PostPage({ params });
    render(ui);

    expect(screen.getByText("Test Post")).toBeInTheDocument();
    // content is rendered as HTML, so we check for the text content
    expect(screen.getByText("Content")).toBeInTheDocument();
    expect(screen.getByText(/Sanitized/)).toBeInTheDocument();
  });

  it("calls notFound if post not found", async () => {
    (postsQueries.getReadablePostBySlug as any).mockResolvedValue(null);
    const params = Promise.resolve({ slug: "not-found" });
    await PostPage({ params });
    expect(notFound).toHaveBeenCalled();
  });

  it("未啟用預覽時不讀取登入狀態", async () => {
    await PostPage({ params: Promise.resolve({ slug: mockPost.slug }) });
    expect(getSession).not.toHaveBeenCalled();
  });

  describe("已啟用草稿預覽", () => {
    beforeEach(() => {
      (draftMode as any).mockResolvedValue({ isEnabled: true });
      vi.mocked(cookies).mockResolvedValue({ get: (name: string) => ({ name, value: "1" }) } as never);
      vi.mocked(postsQueries.getPreviewPost).mockReset().mockResolvedValue({ ...mockPost, status: "DRAFT" } as never);
      (postsQueries.getReadablePostBySlug as any).mockResolvedValue(null);
    });

    it("有 posts:write 時可閱讀草稿", async () => {
      vi.mocked(getSession).mockResolvedValue({ user: { permissions: ["posts:write"] } });
      render(await PostPage({ params: Promise.resolve({ slug: mockPost.slug }) }));
      expect(screen.getByText(mockPost.title)).toBeInTheDocument();
    });

    it.each([
      { reason: "未登入", session: null },
      { reason: "已撤銷寫入權限", session: { user: { permissions: ["posts:read"] } } },
    ])("$reason 時草稿回 404", async ({ session }) => {
      vi.mocked(getSession).mockResolvedValue(session);
      await PostPage({ params: Promise.resolve({ slug: mockPost.slug }) });
      expect(notFound).toHaveBeenCalled();
      expect(postsQueries.getPreviewPost).not.toHaveBeenCalled();
    });

    it("未登入仍可閱讀已發佈文章", async () => {
      vi.mocked(getSession).mockResolvedValue(null);
      (postsQueries.getReadablePostBySlug as any).mockResolvedValue(mockPost);
      render(await PostPage({ params: Promise.resolve({ slug: mockPost.slug }) }));
      expect(screen.getByText(mockPost.title)).toBeInTheDocument();
    });
  });

  it("decodes URL-encoded slug with Chinese characters", async () => {
    // Simulate URL-encoded Chinese slug: 中文-標題
    const encodedSlug = "%E4%B8%AD%E6%96%87-%E6%A8%99%E9%A1%8C";
    const decodedSlug = "中文-標題";
    const params = Promise.resolve({ slug: encodedSlug });

    await PostPage({ params });

    expect(postsQueries.getReadablePostBySlug).toHaveBeenCalledWith(
      expect.objectContaining({ slug: decodedSlug })
    );
  });

  it("handles already decoded slug correctly", async () => {
    const slug = "already-decoded-slug";
    const params = Promise.resolve({ slug });

    await PostPage({ params });

    expect(postsQueries.getReadablePostBySlug).toHaveBeenCalledWith(
      expect.objectContaining({ slug })
    );
  });

  it("renders raw HTML posts inside the isolated iframe frame", async () => {
    (postsQueries.getReadablePostBySlug as any).mockResolvedValue({
      ...mockPost,
      allowRawHtml: true,
      content: "<p>raw content</p>",
    });
    const params = Promise.resolve({ slug: "raw-post" });
    const ui = await PostPage({ params });
    render(ui);
    expect(screen.getByTestId("raw-html-frame")).toBeInTheDocument();
    expect(screen.getByText(/Raw:/)).toBeInTheDocument();
  });

  it("renders the sidebar and stacked discovery panels for a normal post", async () => {
    const params = Promise.resolve({ slug: "test-post" });
    const ui = await PostPage({ params });
    render(ui);

    expect(screen.getByTestId("discovery-panel-sidebar")).toBeInTheDocument();
    expect(screen.getByTestId("discovery-panel-stacked")).toBeInTheDocument();
    expect(screen.queryByTestId("discovery-panel-grid")).not.toBeInTheDocument();
  });

  it("renders only the grid discovery panel for a raw HTML post", async () => {
    (postsQueries.getReadablePostBySlug as any).mockResolvedValue({
      ...mockPost,
      allowRawHtml: true,
      content: "<p>raw content</p>",
    });
    const params = Promise.resolve({ slug: "raw-post" });
    const ui = await PostPage({ params });
    render(ui);

    expect(screen.getByTestId("discovery-panel-grid")).toBeInTheDocument();
    expect(screen.queryByTestId("discovery-panel-sidebar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("discovery-panel-stacked")).not.toBeInTheDocument();
  });
});
