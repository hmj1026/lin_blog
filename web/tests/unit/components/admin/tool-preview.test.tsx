import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Preview, { metadata } from "@/app/(preview)/admin/tools/[id]/preview/page";

const { permission, getAdmin, draft, getLayout, getPostById, getServices, notFound } = vi.hoisted(() => ({
  permission: vi.fn(), getAdmin: vi.fn(), draft: vi.fn(), getLayout: vi.fn(), getPostById: vi.fn(), getServices: vi.fn(),
  notFound: vi.fn(() => { throw new Error("notFound"); }),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/require-admin-page", () => ({ requireAdminPage: permission }));
vi.mock("@/lib/server-queries", () => ({
  toolsQueries: { getAdmin, draft }, siteAppearanceQueries: { getLayout }, postsQueries: { getPostById },
  sitePagesQueries: { getServices }, siteSettingsQueries: { getDefault: vi.fn() },
}));
vi.mock("@/modules/tools", () => ({ toolPublicQueries: {} }));
vi.mock("@/lib/server/storefront", () => ({ getActiveLayout: vi.fn() }));
vi.mock("@/components/layouts", () => {
  const frame = { Header: () => <header>頁首</header>, Footer: () => <footer>頁尾</footer> };
  return {
    LAYOUT_COMPONENTS: {
      CLASSIC: frame,
      V9: { ...frame, templates: { toolDetail: ({ tool }: { tool: { content: { name: string } } }) => <p>V9 範本：{tool.content.name}</p> } },
    },
  };
});
vi.mock("next/navigation", () => ({ notFound }));

const common = { name: "公開名稱", summary: "介紹", whenToUse: "時機", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "" };
const tool = { slug: "test", kind: "ARTICLE", calculatorKey: null, content: { ...common, html: "<p>公開內文</p>" } };
const props = { params: Promise.resolve({ id: "1" }) };
const drafted = (value: object) => draft.mockResolvedValue({ content: value });

describe("工具預覽", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permission.mockResolvedValue([]);
    getAdmin.mockResolvedValue(tool);
    draft.mockResolvedValue(null);
    getLayout.mockResolvedValue("CLASSIC");
  });

  it("以前台範本與版型顯示草稿，內文經過清理", async () => {
    drafted({ ...tool, content: { ...tool.content, name: "草稿名稱", html: "<p>草稿內文</p><script>alert(1)</script>" } });
    const view = render(await Preview(props));
    expect(permission).toHaveBeenCalledWith("posts:write");
    expect(screen.getByRole("heading", { level: 1, name: "草稿名稱" })).toBeVisible();
    expect(screen.getByText("草稿內文")).toBeVisible();
    expect(screen.getByText("頁首")).toBeVisible();
    expect(screen.getByText("頁尾")).toBeVisible();
    expect(view.container.querySelector("script")).toBeNull();
    expect(view.container.querySelector("[data-site-layout='classic']")).not.toBeNull();
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
  it("跟著啟用中的版型挑範本", async () => {
    getLayout.mockResolvedValue("V9");
    render(await Preview(props));
    expect(screen.getByText("V9 範本：公開名稱")).toBeVisible();
  });
  it.each([
    ["未公開的文章", { type: "post", postId: "p" }],
    ["尚未選文章", { type: "post", postId: "" }],
    ["未公開的服務頁", { type: "services" }],
  ])("下一步指向%s時不顯示", async (_name, next) => {
    getPostById.mockResolvedValue({ status: "DRAFT", deletedAt: null, publishedAt: null });
    getServices.mockResolvedValue({ published: false });
    drafted({ ...tool, content: { ...tool.content, next } });
    render(await Preview(props));
    expect(screen.queryByText("下一步：")).not.toBeInTheDocument();
  });
  it("尚未填完的草稿仍可預覽，無效的下載連結不做成連結", async () => {
    drafted({ slug: "test", kind: "DOWNLOAD", calculatorKey: null, content: { ...common, name: "", text: "說明", url: "javascript:alert(1)" } });
    render(await Preview(props));
    expect(screen.getByText("說明")).toBeVisible();
    expect(screen.queryByRole("link", { name: "下載模板" })).not.toBeInTheDocument();
  });
  it("草稿無法解析時說明原因並可回編輯頁", async () => {
    drafted({ ...tool, content: { ...tool.content, html: 5 } });
    render(await Preview(props));
    expect(screen.getByRole("alert")).toHaveTextContent("草稿內容無法解析（content.html）");
    expect(screen.getByRole("link", { name: "回編輯頁" })).toHaveAttribute("href", "/admin/tools/1");
  });
  it("沒有權限時不讀取工具", async () => {
    permission.mockResolvedValue(null);
    render(await Preview(props));
    expect(getAdmin).not.toHaveBeenCalled();
  });
  it("工具不存在時回 404", async () => {
    getAdmin.mockResolvedValue(null);
    await expect(Preview(props)).rejects.toThrow("notFound");
  });
});
