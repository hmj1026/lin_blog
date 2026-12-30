import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminPostForm } from "@/components/admin/post-form";
import { HomepageEditor } from "@/components/admin/homepage/homepage-editor";
import { SiteSettingsForm } from "@/components/admin/site-settings-form";
import { ClassicCopyForm } from "@/components/admin/classic-copy-form";
import { RawHtmlField } from "@/components/admin/post-form/raw-html-field";
import { TiptapEditor } from "@/components/admin/tiptap-editor";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { libraryImage, mediaLibraryFetch } from "./media-library-fetch";
import { mockInitial } from "./post-form/fixtures";

// jsdom 沒有捲動
Element.prototype.scrollIntoView = () => {};

const fetchMock = vi.fn();
// jsdom 沒有版面量測；視覺編輯器插入內容後會在下一個畫格捲到游標
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();
vi.mock("next/image", () => ({ default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <img {...props} alt={props.alt} /> }));
vi.mock("@/components/admin/post-form/preview-modal", async () => (await import("./post-form/mocks")).previewModalMock);

const library = mediaLibraryFetch({ items: [libraryImage("a"), libraryImage("plain", null)] });
const renderAllowed = (ui: React.ReactElement, canUpload = true) =>
  render(<UploadPermissionProvider canUpload={canUpload}>{ui}</UploadPermissionProvider>);

/** 開啟指定欄位的選擇器並選用一張圖。 */
async function pick(label: string, file = "a.png") {
  await userEvent.click(screen.getByRole("button", { name: `從媒體庫選擇${label}` }));
  const dialog = within(screen.getByRole("dialog", { name: `選擇${label}` }));
  await userEvent.click(await dialog.findByRole("button", { name: file }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: `選擇${label}` })).not.toBeInTheDocument());
}
const sentBody = (url: string) => JSON.parse(String(fetchMock.mock.calls.find(([target]) => target === url)![1].body));
const saveResponse = () => Response.json({ success: true, data: { id: "p", updatedAt: "2026-12-25T00:00:00.000Z" } });

// 本檔用真正的視覺編輯器，先載入一次，讓各測試不依賴執行順序
beforeAll(async () => {
  render(<AdminPostForm mode="create" initial={mockInitial} categories={[]} tags={[]} />);
  await screen.findByRole("button", { name: "粗體" }, { timeout: 10_000 });
  cleanup();
}, 20_000);
beforeEach(() => {
  // fixtures 也會替換 fetch，這裡在每個測試前換回本檔的替身
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockImplementation(async (url: string, init?: RequestInit) =>
    String(url).startsWith("/api/uploads") ? library(url, init) : saveResponse());
});

const postForm = (initial = {}) => (
  <AdminPostForm mode="create" categories={[]} tags={[]}
    initial={{ ...mockInitial, slug: "p", title: "文章", excerpt: "摘要", content: "<p>內文</p>", ...initial }} />
);
const save = async () => {
  await userEvent.click(screen.getByRole("button", { name: "儲存" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/posts", expect.anything()));
  return sentBody("/api/posts");
};

describe("文章表單的圖片欄位", () => {
  it("封面帶入替代文字，可改寫後儲存", async () => {
    renderAllowed(postForm());
    await pick("封面");
    const alt = screen.getByLabelText("封面替代文字");
    expect(alt).toHaveValue("a 的替代文字");
    expect(alt).toHaveAttribute("maxLength", "120");

    await userEvent.clear(alt);
    await userEvent.type(alt, "改寫");

    expect(await save()).toMatchObject({ coverImage: "/api/files/a", coverImageAlt: "改寫" });
  });

  it("移除封面時一併清除替代文字", async () => {
    renderAllowed(postForm({ coverImage: "/api/files/a", coverImageAlt: "舊" }));

    await userEvent.click(screen.getByRole("button", { name: "移除封面" }));

    expect(await save()).toMatchObject({ coverImage: null, coverImageAlt: null });
  });

  it("搜尋與分享預設收合，空白欄位使用原文與網站預設圖，選圖後可儲存", async () => {
    renderAllowed(postForm({ seoTitle: " ", seoDescription: " ", ogImage: " " }));
    const summary = screen.getByText("使用標題、摘要與封面");
    expect(summary.closest("details")).not.toHaveAttribute("open");
    await userEvent.click(summary);
    const preview = within(screen.getByTestId("seo-preview"));
    expect(preview.getByText("/blog/p")).toBeVisible();
    expect(preview.getAllByText("文章")).toHaveLength(2);
    expect(preview.getAllByText("摘要")).toHaveLength(2);
    expect(preview.getByText("將使用網站預設圖片")).toBeVisible();
    await pick("分享圖片");
    expect(preview.getByRole("img")).toHaveAttribute("src", "/api/files/a");
    expect(await save()).toMatchObject({ ogImage: "/api/files/a" });
  });

  it("案例可顯示既有外部分享圖片，移除後改用封面", async () => {
    const ogImage = "https://example.org/image.jpg";
    renderAllowed(postForm({ type: "CASE", seoTitle: "自訂", ogImage, coverImage: "/api/files/a" }));
    await userEvent.click(screen.getByText("已自訂：搜尋標題、分享圖片"));
    const preview = within(screen.getByTestId("seo-preview"));
    expect(preview.getByText("/cases/p")).toBeVisible();
    expect(preview.getAllByText("自訂")).toHaveLength(2);
    expect(preview.getByRole("img")).toHaveAttribute("src", ogImage);
    await userEvent.click(screen.getByRole("button", { name: "移除，改用封面" }));
    expect(preview.getByRole("img")).toHaveAttribute("src", "/api/files/a");
    expect(screen.getByText("已自訂：搜尋標題")).toBeVisible();
    expect(await save()).toMatchObject({ ogImage: null });
  });

  it("沒有上傳權限時所有欄位都不提供選擇器", () => {
    renderAllowed(postForm(), false);

    expect(screen.queryByRole("button", { name: /從媒體庫選擇/ })).not.toBeInTheDocument();
  });
});

describe("首頁區塊圖片", () => {
  it.each([["a.png", "a 的替代文字"], ["plain.png", ""]])("選用 %s 帶入圖片與替代文字 %j，可再改寫", async (file, expected) => {
    const sections = structuredClone(DEFAULT_HOMEPAGE);
    renderAllowed(<HomepageEditor initial={sections} draft={null} publicRevision={1} canPublish categories={[]} posts={[]} />);
    const hero = within(screen.getByRole("region", { name: "主視覺" }));
    await userEvent.click(hero.getByRole("button", { name: "編輯主視覺" }));

    await pick("主視覺圖片", file);

    const alt = hero.getByLabelText("圖片替代文字");
    expect(hero.getByLabelText("主視覺圖片網址")).toHaveValue(`/api/files/${file.replace(".png", "")}`);
    expect(alt).toHaveValue(expected);
    await userEvent.type(alt, "改");
    expect(alt).toHaveValue(`${expected}改`);
  });
});

describe("站點設定的圖片欄位", () => {
  const settings = { siteName: "站", showBlogLink: true, authorAvatar: null, brandLogo: null, heroImage: null } as never;

  it.each([
    ["作者與品牌", "作者頭像", "authorAvatar"],
    ["作者與品牌", "品牌標誌", "brandLogo"],
  ])("%s分頁的%s選用後儲存", async (tab, label, key) => {
    renderAllowed(<SiteSettingsForm initialSettings={settings} canUpload />);
    await userEvent.click(screen.getByRole("button", { name: tab }));

    await pick(label);
    await userEvent.click(screen.getByRole("button", { name: "儲存變更" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/site-settings", expect.anything()));
    expect(sentBody("/api/site-settings")).toEqual({ [key]: "/api/files/a" });
  });
});

describe("經典版文案的圖片欄位", () => {
  it("Hero 圖片選用後儲存", async () => {
    renderAllowed(<ClassicCopyForm active initialSettings={{ heroImage: null } as never} />);

    await pick("Hero 圖片");
    await userEvent.click(screen.getByRole("button", { name: "儲存經典版文案" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/site-settings", expect.anything()));
    expect(sentBody("/api/site-settings")).toEqual({ heroImage: "/api/files/a" });
  });
});

describe("內容編輯器", () => {
  it("視覺編輯器：帶入替代文字、改寫後插入", async () => {
    const onChange = vi.fn();
    renderAllowed(<TiptapEditor value="<p>內文</p>" onChange={onChange} />);
    await userEvent.click(await screen.findByRole("button", { name: "從媒體庫選擇內文圖片" }));
    await userEvent.click(await screen.findByRole("button", { name: "a.png" }));
    const alt = await screen.findByLabelText("替代文字");
    expect(alt).toHaveValue("a 的替代文字");
    expect(onChange).not.toHaveBeenCalled();

    await userEvent.clear(alt);
    await userEvent.type(alt, "改寫{Enter}");

    await waitFor(() => expect(onChange.mock.lastCall?.[0]).toContain('src="/api/files/a" alt="改寫"'));
    expect(screen.queryByLabelText("替代文字")).not.toBeInTheDocument();
  });

  it("視覺編輯器：放棄插入不改內容", async () => {
    const onChange = vi.fn();
    renderAllowed(<TiptapEditor value="<p>內文</p>" onChange={onChange} />);
    await userEvent.click(await screen.findByRole("button", { name: "從媒體庫選擇內文圖片" }));
    await userEvent.click(await screen.findByRole("button", { name: "a.png" }));

    await userEvent.click(await screen.findByRole("button", { name: "不插入" }));

    expect(screen.queryByLabelText("替代文字")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("原始 HTML：帶入替代文字、改寫後插入", async () => {
    const onChange = vi.fn();
    renderAllowed(<RawHtmlField value="" onChange={onChange} />);
    await pick("內文圖片");
    const alt = screen.getByLabelText("替代文字（alt）");
    expect(alt).toHaveValue("a 的替代文字");

    await userEvent.clear(alt);
    await userEvent.type(alt, "改寫");
    await userEvent.click(screen.getByRole("button", { name: "插入到游標" }));

    expect(onChange).toHaveBeenCalledWith('<img src="/api/files/a" alt="改寫" />');
  });
});
