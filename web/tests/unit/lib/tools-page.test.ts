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
    list.mockResolvedValue([row, { ...row, kind: "UNKNOWN" }]);
    expect(await listPublicTools()).toHaveLength(1);
    expect(error).toHaveBeenCalled();
  });
  it("未公開的文章不產生下一步連結", async () => {
    getBySlug.mockResolvedValue({ ...row, content: { ...content, next: { type: "post", postId: "p" } } });
    getPostById.mockResolvedValue({ status: "DRAFT", deletedAt: null, publishedAt: null });
    expect((await getPublicTool("list"))?.next).toBeNull();
  });
});
