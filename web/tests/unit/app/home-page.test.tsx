import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import HomeView, { generateStaticParams, metadata } from "@/app/(frontend)/home/[view]/page";
import { getActiveLayout, getEditorialHome } from "@/lib/server/storefront";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

/** 以 rewrite 目的路徑的參數呈現首頁；首頁是非同步元件，測試環境須先取得內容。 */
const Home = async (view = "index") => {
  const { type, props } = await HomeView({ params: Promise.resolve({ view }) }) as ReactElement<object, (props: object) => ReactElement>;
  return type(props);
};

vi.mock("@/lib/server/storefront", () => ({ getActiveLayout: vi.fn(), getEditorialHome: vi.fn() }));

// Mock dependencies
vi.mock("@/lib/server-queries", () => ({
  postsQueries: {
    listPublishedPosts: vi.fn(),
    listActiveCategories: vi.fn(),
  },
  siteSettingsQueries: {
    getOrCreateDefault: vi.fn(),
  },
}));

// Mock Next.js Link & Image
vi.mock("next/link", () => ({
  default: ({ children, href }: any) => <a href={href}>{children}</a>,
}));

vi.mock("next/image", () => ({
  default: ({ priority, unoptimized, fill, quality, blurDataURL, placeholder, loader, ...rest }: any) => 
    <img {...rest} />,
}));

// Mock components
vi.mock("@/components/post-card", () => ({
  PostCard: ({ post }: any) => <div data-testid="post-card">{post.title}</div>,
}));

vi.mock("@/components/section-header", () => ({
  SectionHeader: ({ title }: any) => <div>{title}</div>,
}));

vi.mock("@/components/newsletter-acquisition", () => ({
  NewsletterAcquisition: ({ placement }: { placement?: string }) => <div data-placement={placement}>NewsletterAcquisition</div>,
}));

const mockSettings = {
  heroTitle: "Hero Title",
  heroSubtitle: "Hero Subtitle",
  featuredTitle: "Featured",
  latestTitle: "Latest",
  categoriesTitle: "Categories",
  showNewsletter: true,
};

const mockPosts = [
  { 
    slug: "post-1", 
    title: "Post One", 
    publishedAt: new Date(),
    categories: [],
    tags: [],
    author: { name: "Author", image: null }
  },
];

const mockCategories = [
  { id: "1", name: "Tech", slug: "tech" },
];

describe("Home Page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getActiveLayout).mockResolvedValue({ layout: "CLASSIC", previewing: false });
    (siteSettingsQueries.getOrCreateDefault as any).mockResolvedValue(mockSettings);
    (postsQueries.listPublishedPosts as any).mockResolvedValue(mockPosts);
    (postsQueries.listActiveCategories as any).mockResolvedValue(mockCategories);
  });

  it("標準網址固定為不含查詢參數的首頁", () => {
    expect(metadata.alternates).toEqual({ canonical: "/" });
  });

  it("不在 build 預先產生首頁", async () => {
    expect(await generateStaticParams()).toEqual([]);
  });

  it("index 以外的參數是 404，且不讀取資料", async () => {
    await expect(Home("other")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(postsQueries.listPublishedPosts).not.toHaveBeenCalled();
  });

  it("讀取失敗時拋錯，不呈現空白首頁", async () => {
    (postsQueries.listPublishedPosts as any).mockRejectedValue(new Error("db down"));

    await expect(Home()).rejects.toThrow("db down");
  });

  it("renders hero section and content", async () => {
    const ui = await Home();
    render(ui);

    expect(screen.getByText("Hero Title")).toBeInTheDocument();
    expect(screen.getByText("Hero Subtitle")).toBeInTheDocument();
  });

  it("renders featured and latest posts", async () => {
    const ui = await Home();
    render(ui);

    expect(screen.getByText("Featured")).toBeInTheDocument();
    expect(screen.getByText("Latest")).toBeInTheDocument();
    // PostCard mock renders title
    expect(screen.getAllByText("Post One").length).toBeGreaterThan(0);
  });

  it("編輯風使用自己的首頁，不讀取經典版的資料", async () => {
    vi.mocked(getActiveLayout).mockResolvedValue({ layout: "EDITORIAL", previewing: false });
    vi.mocked(getEditorialHome).mockResolvedValue({ siteName: "行銷靈感誌", sections: [] });
    render(await Home());
    expect(screen.getByRole("heading", { level: 1, name: "行銷靈感誌" })).toBeInTheDocument();
    expect(postsQueries.listPublishedPosts).not.toHaveBeenCalled();
  });

  it("renders categories", async () => {
    const ui = await Home();
    render(ui);

    expect(screen.getByText("Categories")).toBeInTheDocument();
    expect(screen.getByText("Tech")).toBeInTheDocument();
  });

  it("delegates newsletter visibility and availability to the global acquisition boundary", async () => {
    const ui = await Home();
    render(ui);

    expect(screen.getByText("NewsletterAcquisition")).toBeInTheDocument();
  });

  it("首頁區塊的訂閱表單以固定位置代號送出", async () => {
    render(await Home());

    expect(screen.getByText("NewsletterAcquisition")).toHaveAttribute("data-placement", "HOME");
  });
});
