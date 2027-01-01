import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Page from "@/app/(admin)/admin/tools/[id]/page";

const { getAdmin, draft, publicRevision, listPublishedPosts, notFound, reload } = vi.hoisted(() => ({
  getAdmin: vi.fn(), draft: vi.fn(), publicRevision: vi.fn(), listPublishedPosts: vi.fn(),
  notFound: vi.fn(() => { throw new Error("notFound"); }), reload: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/require-admin-page", () => ({ requireAdminPage: async () => [] }));
vi.mock("@/lib/server-queries", () => ({ toolsQueries: { getAdmin, draft, publicRevision }, postsQueries: { listPublishedPosts } }));
vi.mock("@/modules/posts", () => ({ isReadablePost: () => true }));
vi.mock("@/components/admin/tool-editor", () => ({ ToolEditor: () => <p>編輯表單</p> }));
vi.mock("next/navigation", () => ({ notFound, useRouter: () => ({ refresh: reload }) }));

const common = { name: "工具", summary: "", whenToUse: "", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "" };
const good = { slug: "tool", kind: "ARTICLE", calculatorKey: null, content: { ...common, html: "" } };
const broken = { ...good, content: { ...common, html: 5 } };
const props = { params: Promise.resolve({ id: "1" }) };

describe("工具編輯頁的草稿", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAdmin.mockResolvedValue({ ...broken, published: false, publicSlug: "tool" });
    draft.mockResolvedValue({ content: broken, revision: 7, editorName: null, updatedAt: new Date() });
    publicRevision.mockResolvedValue(0);
    listPublishedPosts.mockResolvedValue([]);
  });

  it("草稿格式損壞時說明原因，確認後捨棄草稿", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ success: true, data: null }));
    render(await Page(props));
    expect(screen.getByRole("alert")).toHaveTextContent("草稿內容無法解析");
    fireEvent.click(screen.getByRole("button", { name: "捨棄草稿" }));
    fireEvent.click(screen.getByRole("button", { name: "確認捨棄" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(fetcher).toHaveBeenCalledWith("/api/tools/1/draft", expect.objectContaining({ method: "DELETE", body: JSON.stringify({ revision: 7 }) }));
    vi.restoreAllMocks();
  });
  it("捨棄失敗時顯示原因", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ success: false, message: "草稿已被其他人修改" }, { status: 412 }));
    render(await Page(props));
    fireEvent.click(screen.getByRole("button", { name: "捨棄草稿" }));
    fireEvent.click(screen.getByRole("button", { name: "確認捨棄" }));
    await waitFor(() => expect(screen.getByText("草稿已被其他人修改")).toBeVisible());
    expect(reload).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
  it("草稿正常時顯示編輯表單", async () => {
    getAdmin.mockResolvedValue({ ...good, published: false, publicSlug: "tool" });
    draft.mockResolvedValue({ content: good, revision: 7, editorName: null, updatedAt: new Date() });
    render(await Page(props));
    expect(screen.getByText("編輯表單")).toBeVisible();
  });
  it("沒有草稿而工具資料損壞時回 404", async () => {
    draft.mockResolvedValue(null);
    await expect(Page(props)).rejects.toThrow("notFound");
  });
});
