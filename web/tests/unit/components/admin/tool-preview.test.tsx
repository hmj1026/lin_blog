import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Preview, { metadata } from "@/app/(preview)/admin/tools/[id]/preview/page";

const { permission, getAdmin, draft, notFound } = vi.hoisted(() => ({ permission: vi.fn(), getAdmin: vi.fn(), draft: vi.fn(), notFound: vi.fn(() => { throw new Error("notFound"); }) }));
vi.mock("@/lib/server/require-admin-page", () => ({ requireAdminPage: permission }));
vi.mock("@/lib/server-queries", () => ({ toolsQueries: { getAdmin, draft } }));
vi.mock("next/navigation", () => ({ notFound }));
const common = { name: "公開名稱", summary: "介紹", whenToUse: "時機", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "" };
const tool = { slug: "test", kind: "ARTICLE", calculatorKey: null, content: { ...common, html: "<p>公開內文</p>" } };
const props = { params: Promise.resolve({ id: "1" }) };

describe("工具預覽", () => {
  it("要求權限並優先顯示已清理的草稿", async () => {
    permission.mockResolvedValue([]);
    getAdmin.mockResolvedValue(tool);
    draft.mockResolvedValue({ content: { ...tool, content: { ...tool.content, name: "草稿名稱", html: "<p>草稿內文</p><script>alert(1)</script>" } } });
    const view = render(await Preview(props));
    expect(permission).toHaveBeenCalledWith("posts:write");
    expect(screen.getByText("草稿名稱")).toBeVisible();
    expect(screen.getByText("草稿內文")).toBeVisible();
    expect(view.container.querySelector("script")).toBeNull();
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
  it("沒有草稿時顯示未上架內容", async () => {
    permission.mockResolvedValue([]);
    getAdmin.mockResolvedValue(tool);
    draft.mockResolvedValue(null);
    render(await Preview(props));
    expect(screen.getByText("公開內文")).toBeVisible();
  });
  it("沒有權限時不讀取工具", async () => {
    permission.mockResolvedValue(null);
    getAdmin.mockClear();
    render(await Preview(props));
    expect(getAdmin).not.toHaveBeenCalled();
  });
  it("工具不存在時回 404", async () => {
    permission.mockResolvedValue([]);
    getAdmin.mockResolvedValue(null);
    await expect(Preview(props)).rejects.toThrow("notFound");
  });
});
