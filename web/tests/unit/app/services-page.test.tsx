import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ServicesPageRoute, { generateMetadata } from "@/app/(frontend)/services/page";
import { postsQueries, sitePagesQueries, siteSettingsQueries } from "@/lib/server-queries";
import { servicesPageSchema } from "@/modules/site-pages/client";

const form = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/draft-preview", () => ({ getPreviewLayout: vi.fn() }));
vi.mock("@/lib/server-queries", () => ({
  inquiryQueries: { getFormAvailability: form },
  postsQueries: { listPublishedPosts: vi.fn(), listPublishedPostsPaginated: vi.fn(async () => ({ pagination: { total: 1 } })) },
  siteAppearanceQueries: { getLayout: async () => "CLASSIC" },
  sitePagesQueries: { getServices: vi.fn(), getCollaboration: vi.fn(async () => ({ published: false })) },
  siteSettingsQueries: { getDefault: vi.fn() },
}));
vi.mock("@/lib/server/tools-page", () => ({ listPublicTools: async () => [], hasPublishedTools: async () => false }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); } }));

const service = (id: string, patch: object = {}) => ({ id, name: `服務 ${id}`, summary: "說明", items: ["項目"], enabled: true, ...patch });
const given = (patch: object) => vi.mocked(sitePagesQueries.getServices).mockResolvedValue(servicesPageSchema.parse({
  title: "頁面標題", intro: "頁面說明", services: [service("a"), service("b", { name: "下架機密", enabled: false })], published: true, ...patch,
}));
const caseId = "cabcdefghijk";
const casePost = (patch: object = {}) => ({
  id: caseId, slug: "demo", type: "CASE", status: "PUBLISHED", publishedAt: new Date(0), deletedAt: null,
  title: "公開案例", excerpt: "摘要", coverImage: null, categories: [], ...patch,
}) as never;

beforeEach(() => {
  vi.clearAllMocks();
  form.mockResolvedValue({ types: [{ fieldGroup: "PROJECT" }] });
  vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ showContact: true, showCases: true } as never);
  vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue([casePost()]);
});

describe("服務項目公開頁", () => {
  it("未公開時回 404，也不提供頁面標題與說明", async () => {
    given({ published: false, title: "機密" });
    await expect(ServicesPageRoute()).rejects.toThrow("404");
    expect(await generateMetadata()).toEqual({});
  });

  it("讀取失敗時拋錯，不誤報為 404", async () => {
    vi.mocked(sitePagesQueries.getServices).mockRejectedValue(new Error("查詢失敗"));
    await expect(ServicesPageRoute()).rejects.toThrow("查詢失敗");
  });

  it("不顯示下架的服務；合作聯絡頁關閉時不顯示詢問連結", async () => {
    given({});
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ showContact: false } as never);
    render(await ServicesPageRoute());
    expect(screen.getByRole("heading", { name: "服務 a" })).toBeVisible();
    expect(document.body).not.toHaveTextContent("下架機密");
    expect(screen.queryByRole("link", { name: /詢問/ })).toBeNull();
  });

  it("合作聯絡頁開啟且有接案類型時，顯示該服務的詢問連結", async () => {
    given({});
    render(await ServicesPageRoute());
    expect(screen.getByRole("link", { name: "詢問這項服務：服務 a" })).toHaveAttribute("href", "/contact?service=a");
  });

  it("合作聯絡頁開啟但只有講課類型時，不顯示詢問連結", async () => {
    given({});
    form.mockResolvedValueOnce({ types: [{ fieldGroup: "LECTURE" }] });
    render(await ServicesPageRoute());
    expect(screen.getByRole("heading", { name: "服務 a" })).toBeVisible();
    expect(screen.queryByRole("link", { name: /詢問這項服務/ })).toBeNull();
  });

  it("顯示指定的公開案例", async () => {
    given({ caseId });
    render(await ServicesPageRoute());
    expect(screen.getByRole("link", { name: /公開案例/ })).toHaveAttribute("href", "/cases/demo");
  });

  it.each([
    ["案例未公開", () => vi.mocked(postsQueries.listPublishedPosts).mockResolvedValue([])],
    ["案例頁關閉", () => vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ showCases: false } as never)],
  ])("%s時不輸出案例區塊", async (_name, arrange) => {
    given({ caseId });
    arrange();
    render(await ServicesPageRoute());
    expect(screen.queryByRole("heading", { name: "精選案例" })).toBeNull();
  });

  it("搜尋與分享文字：有填寫時採用，留空時使用標題、說明與預設圖片", async () => {
    given({});
    expect(await generateMetadata()).toMatchObject({
      title: "頁面標題", description: "頁面說明", alternates: { canonical: "/services" }, openGraph: { images: [{ url: "/og-default.jpg" }] },
    });
    given({ seoTitle: "搜尋標題", seoDescription: "搜尋說明", ogImage: "/api/files/x" });
    expect(await generateMetadata()).toMatchObject({
      title: "搜尋標題", description: "搜尋說明", openGraph: { images: [{ url: "/api/files/x" }] }, twitter: { images: ["/api/files/x"] },
    });
  });
});
