import { beforeEach, describe, expect, it, vi } from "vitest";

const { list, getBySlug, getPostById, getServices, getDefault, error } = vi.hoisted(() => ({
  list: vi.fn(),
  getBySlug: vi.fn(),
  getPostById: vi.fn(),
  getServices: vi.fn(),
  getDefault: vi.fn(),
  error: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/modules/tools", () => ({ toolPublicQueries: { list, getBySlug } }));
vi.mock("@/lib/server-queries", () => ({ postsQueries: { getPostById }, sitePagesQueries: { getServices }, siteSettingsQueries: { getDefault } }));
vi.mock("@/lib/logger", () => ({ logger: { error } }));
import { getPublicTool, listPublicTools } from "@/lib/server/tools-page";

const content = { name: "清單", summary: "介紹", whenToUse: "使用時", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "", items: [{ id: "1", text: "第一項", important: true }] };
const row = { slug: "list", kind: "CHECKLIST", calculatorKey: null, content, updatedAt: new Date() };

describe("工具公開讀取", () => {
  beforeEach(() => vi.clearAllMocks());
  it("略過壞資料並記錄", async () => {
    list.mockResolvedValue([row, { ...row, slug: "broken", id: "broken-id", kind: "UNKNOWN" }]);
    expect(await listPublicTools()).toHaveLength(1);
    expect(error).toHaveBeenCalledWith("tools.invalid_content", { code: "INVALID_TOOL", slug: "broken", id: "broken-id" });
  });
  it("未公開的文章不產生下一步連結", async () => {
    getBySlug.mockResolvedValue({ ...row, content: { ...content, next: { type: "post", postId: "p" } } });
    getPostById.mockResolvedValue({ status: "DRAFT", deletedAt: null, publishedAt: null });
    expect((await getPublicTool("list"))?.next).toBeNull();
  });
});

describe("下一步與回應內容", () => {
  beforeEach(() => vi.clearAllMocks());
  const linked = (next: object) => getBySlug.mockResolvedValue({ ...row, content: { ...content, next } });
  const published = { status: "PUBLISHED", deletedAt: null, publishedAt: new Date("2026-01-01"), title: "下一篇", slug: "next" };

  it("公開的文章產生連結", async () => {
    linked({ type: "post", postId: "p" });
    getPostById.mockResolvedValue({ ...published, type: "ARTICLE" });
    expect((await getPublicTool("list"))?.next).toEqual({ href: "/blog/next", label: "下一篇" });
  });
  it.each([[true, { href: "/cases/next", label: "下一篇" }], [false, null]])("案例在 showCases=%s 時的連結", async (showCases, expected) => {
    linked({ type: "post", postId: "p" });
    getPostById.mockResolvedValue({ ...published, type: "CASE" });
    getDefault.mockResolvedValue({ showCases });
    expect((await getPublicTool("list"))?.next).toEqual(expected);
  });
  it.each([[true, { href: "/services", label: "看看我能幫什麼" }], [false, null]])("服務頁公開狀態 %s 時的連結", async (isPublished, expected) => {
    linked({ type: "services" });
    getServices.mockResolvedValue({ published: isPublished });
    expect((await getPublicTool("list"))?.next).toEqual(expected);
  });
  it("圖文說明回傳清理後的內文", async () => {
    getBySlug.mockResolvedValue({ ...row, kind: "ARTICLE", content: { ...content, html: '<p onclick="run()">唯一段落</p>' } });
    expect((await getPublicTool("list"))?.html).toBe("<p>唯一段落</p>");
  });
});
