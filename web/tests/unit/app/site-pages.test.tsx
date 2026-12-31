import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Contact, { generateMetadata as contactMeta } from "@/app/(frontend)/contact/page";
import Collaboration, { generateMetadata as collaborationMeta } from "@/app/(frontend)/collaboration/page";
import sitemap from "@/app/sitemap";

const { settings, page, services, posts, error, form } = vi.hoisted(() => ({
  settings: vi.fn(), services: vi.fn(async () => ({ published: false })), page: vi.fn(), posts: vi.fn(), error: vi.fn(),
  form: vi.fn(async () => ({ available: false, reasons: ["form-off"], types: [] as unknown[], services: [] as unknown[] })),
}));
vi.mock("@/components/contact/contact-form", () => ({
  ContactForm: ({ types, services, typeParam, serviceParam }: { types: unknown[]; services: unknown[]; typeParam: string | null; serviceParam: string | null }) => (
    <form data-testid="contact-form" data-types={types.length} data-type-param={typeParam ?? ""}
      data-services={services.length} data-service-param={serviceParam ?? ""} />
  ),
}));
vi.mock("@/lib/server-queries", () => ({
  inquiryQueries: { getFormAvailability: form },
  siteSettingsQueries: { getDefault: settings },
  sitePagesQueries: { getCollaboration: page, getServices: services },
  postsQueries: { listPublishedForSitemap: posts },
}));
vi.mock("@/lib/server/storefront", async (importOriginal) => ({
  ...await importOriginal<object>(), getActiveLayout: async () => ({ layout: "CLASSIC" }),
}));
vi.mock("@/lib/logger", () => ({ logger: { error } }));
vi.mock("next/navigation", () => ({ notFound: () => { throw Error("404"); } }));

const contactPage = (type?: string | string[], service?: string | string[]) => Contact({ searchParams: Promise.resolve({ ...(type ? { type } : {}), ...(service ? { service } : {}) }) });

it("表單可用時顯示表單並帶入網址參數，Email 與社群作為備用", async () => {
  settings.mockResolvedValue({ showContact: true, contactEmail: "a@example.org", showLine: true, lineUrl: "https://line.me/" });
  form.mockResolvedValueOnce({ available: true, reasons: [], types: [{}, {}], services: [{}] });
  render(await contactPage("lecture", "seo"));
  expect(screen.getByTestId("contact-form")).toHaveAttribute("data-types", "2");
  expect(screen.getByTestId("contact-form")).toHaveAttribute("data-type-param", "lecture");
  expect(screen.getByTestId("contact-form")).toHaveAttribute("data-services", "1");
  expect(screen.getByTestId("contact-form")).toHaveAttribute("data-service-param", "seo");
  expect(screen.getByRole("heading", { level: 2, name: "其他聯絡方式" })).toBeVisible();
  expect(screen.getByText("a@example.org")).toHaveAttribute("href", "mailto:a@example.org");
});

it("表單不可用時退回 Email 與社群連結", async () => {
  settings.mockResolvedValue({ showContact: true, contactEmail: "a@example.org" });
  render(await contactPage(["project", "lecture"]));
  expect(screen.queryByTestId("contact-form")).toBeNull();
  expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  expect(screen.getByText("a@example.org")).toBeVisible();
});

for (const [name, component, metadata, query, path] of [
  ["合作聯絡", contactPage, contactMeta, settings, "/contact"],
  ["合作邀約", Collaboration, collaborationMeta, page, "/collaboration"],
] as const) {
  it(name + "的標準網址不含查詢參數", async () => {
    query.mockResolvedValue({ showContact: true, published: true });
    expect((await metadata()).alternates).toEqual({ canonical: path });
  });
  it(name + "未發布時回 404 且不洩漏草稿", async () => {
    query.mockResolvedValue({ showContact: false, published: false, contactTitle: "草稿", title: "草稿", seoTitle: "草稿" });
    await expect(component()).rejects.toThrow("404");
    expect(await metadata()).toEqual({});
  });
  it(name + "讀取失敗時拋錯，不誤報為 404", async () => {
    query.mockRejectedValue(Error("查詢失敗"));
    await expect(component()).rejects.toThrow("查詢失敗");
    await expect(metadata()).rejects.toThrow("查詢失敗");
  });
  it(name + "空白欄位使用預設標題且不顯示空區塊", async () => {
    query.mockResolvedValue({ showContact: true, published: true, title: " ", contactTitle: " ", contactEmail: " ", contactDesc: " " });
    const { container } = render(await component());
    expect(screen.getByRole("heading")).toHaveTextContent(name);
    expect(await metadata()).toMatchObject({ title: name });
    expect(container.querySelector("form, a, p, [data-testid=social-links]")).toBeNull();
  });
}

it("聯絡頁提供信箱和已啟用的社群連結", async () => {
  settings.mockResolvedValue({ showContact: true, contactTitle: "來信", contactDesc: "說明", contactEmail: "a@example.org", showLine: true, lineUrl: "https://line.me/" });
  render(await contactPage());
  expect(screen.getByText("說明")).toBeVisible();
  expect(screen.getByText("a@example.org")).toHaveAttribute("href", "mailto:a@example.org");
  expect(screen.getByTitle("LINE")).toHaveAttribute("href", "https://line.me/");
  expect(await contactMeta()).toMatchObject({ title: "來信", description: "說明" });
});

it("合作頁顯示內文並優先採用搜尋標題", async () => {
  const data = { published: true, title: "合作", content: "<p>提案</p>", seoDescription: "方式" };
  page.mockResolvedValue(data);
  render(await Collaboration());
  expect(screen.getByText("提案")).toBeVisible();
  expect(await collaborationMeta()).toMatchObject({ title: "合作" });
  page.mockResolvedValue({ ...data, seoTitle: "邀約" });
  expect(await collaborationMeta()).toMatchObject({ title: "邀約", description: "方式" });
});

it.each([0,1,2,3,4,5,6,7])("網站地圖依各頁發布狀態收錄，組合 %i", async (mask) => {
  settings.mockResolvedValue({ showAbout: Boolean(mask & 1), showContact: Boolean(mask & 2) });
  page.mockResolvedValue({ published: Boolean(mask & 4) });
  posts.mockResolvedValue([]);
  const paths = (await sitemap()).map(entry => new URL(entry.url).pathname);
  ["/about", "/contact", "/collaboration"].forEach((path, i) => {
    expect(paths.includes(path)).toBe(Boolean(mask & (1 << i)));
  });
});

it.each([true, false])("服務項目公開（%s）時才收錄在網站地圖", async (published) => {
  settings.mockResolvedValue(null);
  page.mockResolvedValue({ published: false });
  posts.mockResolvedValue([]);
  services.mockResolvedValueOnce({ published });
  expect((await sitemap()).some(({ url }) => new URL(url).pathname === "/services")).toBe(published);
});

it("網站地圖各來源失敗不影響其他項目", async () => {
  settings.mockRejectedValue(Error());
  page.mockResolvedValue({ published: true });
  posts.mockResolvedValue([{ slug: "ok", updatedAt: new Date() }]);
  const paths = async () => (await sitemap()).map(entry => new URL(entry.url).pathname);
  expect(await paths()).toEqual(expect.arrayContaining(["/blog/ok", "/collaboration"]));
  expect(error).toHaveBeenCalledWith("sitemap.generate.error", { code: "SETTINGS_QUERY_FAILED" });
  settings.mockResolvedValue({ showContact: true });
  posts.mockRejectedValue(Error());
  expect(await paths()).toEqual(expect.arrayContaining(["/contact", "/collaboration"]));
  page.mockRejectedValue(Error());
  expect(await paths()).toContain("/contact");
  expect(error).toHaveBeenCalledWith("sitemap.generate.error", { code: "COLLABORATION_QUERY_FAILED" });
});

it("合作邀約以沙箱隔離原始 HTML", async () => {
  page.mockResolvedValue({
    published: true, allowRawHtml: true, showRawHtmlToc: true,
    content: "<h2>邀約流程</h2><p>請來信</p>",
  });
  const { container } = render(await Collaboration());
  const frame = container.querySelector("iframe");
  expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  expect(frame?.getAttribute("srcdoc")).toContain("請來信");
  expect(screen.queryByText("請來信")).toBeNull();
});
