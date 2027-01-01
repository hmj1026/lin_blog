import { describe, expect, it, vi } from "vitest";

const { listPublicTools, getPublicTool } = vi.hoisted(() => ({ listPublicTools: vi.fn(), getPublicTool: vi.fn() }));
vi.mock("@/lib/server/tools-page", () => ({ listPublicTools, getPublicTool }));
vi.mock("@/components/templates", () => ({ getTemplate: async (_key: string, fallback: unknown) => fallback }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); } }));
import ToolsPage, { generateMetadata as listMetadata } from "@/app/(frontend)/tools/page";
import ToolPage, { generateMetadata } from "@/app/(frontend)/tools/[slug]/page";

const params = Promise.resolve({ slug: "demo" });
const tool = { slug: "demo", kind: "CHECKLIST", calculatorKey: null, preview: { items: ["項目"] }, content: { name: "名稱", summary: "介紹", whenToUse: "", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "", items: [] } };

describe("工具公開路由", () => {
  it("沒有工具時列表回傳 404", async () => {
    listPublicTools.mockResolvedValue([]);
    await expect(ToolsPage()).rejects.toThrow("404");
    expect(await listMetadata()).toEqual({});
  });
  it("沒有公開工具時詳情回傳 404", async () => {
    getPublicTool.mockResolvedValue(null);
    await expect(ToolPage({ params })).rejects.toThrow("404");
    expect(await generateMetadata({ params })).toEqual({});
  });
  it("SEO 空白時使用名稱、介紹與預設圖片", async () => {
    getPublicTool.mockResolvedValue({ tool, next: null, html: null });
    expect(await generateMetadata({ params })).toMatchObject({ title: "名稱", description: "介紹", alternates: { canonical: "/tools/demo" }, openGraph: { images: [{ url: "/og-default.jpg" }] } });
  });
});
