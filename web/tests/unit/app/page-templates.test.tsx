import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import AboutPage from "@/app/(frontend)/about/page";
import BlogPage from "@/app/(frontend)/blog/page";
import PostPage from "@/app/(frontend)/blog/[slug]/page";
import CasesPage from "@/app/(frontend)/cases/page";
import CasePage from "@/app/(frontend)/cases/[slug]/page";
import CategoryPage from "@/app/(frontend)/category/[category]/page";
import CollaborationPage from "@/app/(frontend)/collaboration/page";
import ContactPage from "@/app/(frontend)/contact/page";
import LifePage from "@/app/(frontend)/life/page";
import LifeCategoryPage from "@/app/(frontend)/life/[category]/page";
import SearchPage from "@/app/(frontend)/search/page";
import ServicesPage from "@/app/(frontend)/services/page";
import TagPage from "@/app/(frontend)/tag/[tag]/page";
import { getActiveLayout } from "@/lib/server/storefront";
import { postsQueries } from "@/lib/server-queries";

const stubs = vi.hoisted(() => ({
  postList: () => null, post: () => null, caseList: () => null, case: () => null,
  services: () => null, contentPage: () => null, contact: () => null,
}));

vi.mock("@/components/layouts", () => ({ LAYOUT_COMPONENTS: { CLASSIC: {}, EDITORIAL: { templates: stubs } } }));
vi.mock("@/lib/server/storefront", () => ({
  getActiveLayout: vi.fn(),
  getPublishedPages: vi.fn(async () => ({})),
  getServicesPageView: vi.fn(async () => ({})),
}));
vi.mock("@/lib/server/draft-preview", () => ({ canPreviewDraft: vi.fn(async () => false) }));
vi.mock("@/lib/frontend/post", () => ({ toFrontendPost: vi.fn((post) => post) }));
vi.mock("@/lib/frontend/public-settings", () => ({ readPublicSettings: vi.fn(async () => null) }));
vi.mock("@/lib/server-queries", () => {
  const page = { data: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 } };
  return {
    postsQueries: {
      listActiveCategories: vi.fn(async () => []),
      listActiveTags: vi.fn(async () => []),
      listPublishedPosts: vi.fn(async () => []),
      listPublishedPostsPaginated: vi.fn(async () => page),
      listRelatedPublishedPosts: vi.fn(async () => []),
      listPublicIndustries: vi.fn(async () => []),
      getCategoryBySlug: vi.fn(),
      findTagsBySlugOrName: vi.fn(async () => [{ name: "標籤" }]),
      getReadablePostBySlug: vi.fn(),
    },
    siteSettingsQueries: { getDefault: vi.fn(async () => ({ showAbout: true, showContact: true, showCases: true })) },
    sitePagesQueries: {
      getCollaboration: vi.fn(async () => ({ published: true })),
      getServices: vi.fn(async () => ({ published: true })),
    },
    inquiryQueries: { getFormAvailability: vi.fn(async () => ({ available: false })) },
    discoveryQueries: { searchPublicPosts: vi.fn(async () => ({ kind: "empty-query" })) },
  };
});

const params = <T,>(value: T) => Promise.resolve(value);
const withPost = (type: "ARTICLE" | "CASE") =>
  vi.mocked(postsQueries.getReadablePostBySlug).mockResolvedValue({ slug: "a", type } as never);
const withCategory = (purpose: "PROFESSIONAL" | "LIFE") =>
  vi.mocked(postsQueries.getCategoryBySlug).mockResolvedValue({ slug: "c", name: "分類", purpose } as never);

type Route = [name: string, key: keyof typeof stubs, shared: string, render: () => unknown];

const ROUTES: Route[] = [
  ["文章列表", "postList", "PostListTemplate", () => BlogPage({ searchParams: params({}) })],
  ["分類", "postList", "PostListTemplate", () => { withCategory("PROFESSIONAL"); return CategoryPage({ params: params({ category: "c" }) }); }],
  ["標籤", "postList", "PostListTemplate", () => TagPage({ params: params({ tag: "t" }) })],
  ["生活", "postList", "PostListTemplate", () => LifePage({ searchParams: params({}) })],
  ["生活分類", "postList", "PostListTemplate", () => { withCategory("LIFE"); return LifeCategoryPage({ params: params({ category: "c" }) }); }],
  ["搜尋結果", "postList", "PostListTemplate", () => SearchPage({ searchParams: params({}) })],
  ["文章", "post", "PostDetail", () => { withPost("ARTICLE"); return PostPage({ params: params({ slug: "a" }) }); }],
  ["案例列表", "caseList", "CaseListTemplate", () => CasesPage({})],
  ["案例", "case", "PostDetail", () => { withPost("CASE"); return CasePage({ params: params({ slug: "a" }) }); }],
  ["服務項目", "services", "ServicesTemplate", () => ServicesPage()],
  ["關於我", "contentPage", "SiteContentPage", () => AboutPage()],
  ["合作邀約", "contentPage", "SiteContentPage", () => CollaborationPage()],
  ["聯絡", "contact", "ContactTemplate", () => ContactPage({ searchParams: params({}) })],
];

type Component = (...args: never[]) => unknown;

/** 文章與案例的範本包在路由輸出的結構化資料與計數之內。 */
const typeOf = async (render: Route[3]) => {
  const element = (await render()) as ReactElement<{ children: ReactElement }>;
  const template = (element.type as Component).name === "PostEssentials" ? element.props.children : element;
  return template.type as Component;
};

beforeEach(() => vi.clearAllMocks());

describe.each(ROUTES)("%s頁的範本", (_name, key, shared, render) => {
  it("版型有提供範本時使用它", async () => {
    vi.mocked(getActiveLayout).mockResolvedValue({ layout: "EDITORIAL", previewing: true });
    expect(await typeOf(render)).toBe(stubs[key]);
  });

  it("版型沒有提供時使用共用範本", async () => {
    vi.mocked(getActiveLayout).mockResolvedValue({ layout: "CLASSIC", previewing: false });
    expect((await typeOf(render)).name).toBe(shared);
  });
});
