import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import AboutPage, { generateMetadata } from "@/app/(frontend)/about/page";
import { siteSettingsQueries } from "@/lib/server-queries";

vi.mock("@/lib/server-queries", () => ({ siteSettingsQueries: { getDefault: vi.fn() } }));
vi.mock("@/lib/server/storefront", () => ({ getActiveLayout: async () => ({ layout: "CLASSIC" }) }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(() => { throw new Error("not-found"); }) }));
vi.mock("@/components/raw-html-post-frame", () => ({ RawHtmlPostFrame: () => <div data-testid="raw-frame" /> }));

const published = {
  showAbout: true, siteDescription: "站點說明", aboutTitle: "我是誰", aboutContent: "<h2>經歷</h2>",
  aboutAllowRawHtml: false, aboutShowRawHtmlToc: false,
  aboutSeoTitle: null, aboutSeoDescription: null, aboutHideTitle: false,
};
const given = (extra: object = {}) => vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({ ...published, ...extra } as never);

describe("/about", () => {
  beforeEach(() => vi.clearAllMocks());

  it("使用自訂的 SEO 標題與說明，社群分享相同", async () => {
    given({ aboutSeoTitle: "搜尋標題", aboutSeoDescription: "搜尋說明" });
    expect(await generateMetadata()).toEqual({
      title: "搜尋標題",
      description: "搜尋說明",
      openGraph: { title: "搜尋標題", description: "搜尋說明", url: "/about", type: "website" },
      alternates: { canonical: "/about" },
    });
  });

  it.each([["我是誰", "我是誰"], ["  ", "關於我"], [null, "關於我"]])(
    "SEO 欄位留空且頁面標題為 %j 時，標題為 %s、說明用站點說明",
    async (aboutTitle, title) => {
      given({ aboutTitle });
      expect(await generateMetadata()).toMatchObject({ title, description: "站點說明" });
    },
  );

  it("沒有 SEO 說明時以摘要作為搜尋描述", async () => {
    given({ aboutExcerpt: "我的摘要" });
    expect(await generateMetadata()).toMatchObject({ description: "我的摘要", openGraph: { description: "我的摘要" } });
    given({ aboutExcerpt: "我的摘要", aboutSeoDescription: "搜尋說明" });
    expect(await generateMetadata()).toMatchObject({ description: "搜尋說明" });
  });

  it.each([
    [false, false, ["HEADER", "SECTION"]],
    [true, false, ["H1", "SECTION"]],
    [false, true, ["HEADER", "DIV"]],
  ])("摘要與圖片留空時不輸出任何節點（隱藏標題區：%s、原始 HTML：%s）", async (aboutHideTitle, aboutAllowRawHtml, tags) => {
    given({ aboutHideTitle, aboutAllowRawHtml, aboutExcerpt: null, aboutPortrait: null, aboutPortraitAlt: null });
    render(await AboutPage());
    expect([...screen.getByTestId("about-page").children].map(({ tagName }) => tagName)).toEqual(tags);
  });

  it.each([[false, false], [true, false], [false, true]])(
    "摘要與圖片顯示在內文之前（隱藏標題區：%s、原始 HTML：%s）",
    async (aboutHideTitle, aboutAllowRawHtml) => {
      given({ aboutHideTitle, aboutAllowRawHtml, aboutExcerpt: "我的摘要", aboutPortrait: "/images/me.png", aboutPortraitAlt: "站長的照片" });
      render(await AboutPage());
      const [, intro, body] = screen.getByTestId("about-page").children;
      expect(within(intro as HTMLElement).getByText("我的摘要")).toBeInTheDocument();
      expect(within(intro as HTMLElement).getByRole("img", { name: "站長的照片" })).toBeInTheDocument();
      expect(body).not.toBeUndefined();
    },
  );

  it.each([
    ["只有摘要", { aboutExcerpt: "我的摘要" }, 0],
    ["只有圖片", { aboutPortrait: "/images/me.png", aboutPortraitAlt: "站長的照片" }, 1],
  ])("%s時只顯示該項", async (_name, fields, images) => {
    given(fields);
    render(await AboutPage());
    expect(screen.queryAllByRole("img")).toHaveLength(images);
    expect(screen.queryAllByText("我的摘要")).toHaveLength(1 - images);
  });

  it("站點說明也空白時不指定說明，沿用網站預設", async () => {
    given({ siteDescription: null });
    const metadata = await generateMetadata();
    expect(metadata).not.toHaveProperty("description");
    expect(metadata.openGraph).not.toHaveProperty("description");
  });

  it("頁面未啟用時回 404，metadata 不含任何 SEO 文字", async () => {
    given({ showAbout: false, aboutSeoTitle: "搜尋標題", aboutSeoDescription: "搜尋說明" });
    expect(await generateMetadata()).toEqual({});
    await expect(AboutPage()).rejects.toThrow("not-found");
  });

  it("未隱藏時顯示系統標題區", async () => {
    given();
    render(await AboutPage());
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).closest("header")).not.toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).not.toHaveClass("sr-only");
  });

  it.each([false, true])("隱藏標題區時只保留供輔助科技的主標題（原始 HTML：%s）", async (raw) => {
    given({ aboutHideTitle: true, aboutAllowRawHtml: raw });
    const { container } = render(await AboutPage());
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent("我是誰");
    expect(headings[0]).toHaveClass("sr-only");
    expect(container.querySelector("header")).toBeNull();
  });
});
