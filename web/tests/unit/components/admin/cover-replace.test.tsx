import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsPanel } from "@/components/admin/post-form/settings-panel";
import { HomepageEditor } from "@/components/admin/homepage/homepage-editor";
import { CoverUploader } from "@/components/admin/post-form/cover-uploader";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import { useState } from "react";
import { libraryImage, mediaLibraryFetch } from "./media-library-fetch";

vi.mock("next/image", () => ({ default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <img {...props} alt={props.alt} /> }));
vi.mock("@/components/admin/post-form/utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/admin/post-form/utils")>(),
  getImageDimensions: async () => ({ width: 2000, height: 1200 }),
}));
vi.mock("@/components/admin/image-cropper-modal", () => ({
  ImageCropperModal: ({ file, onConfirm, onCancel }: {
    file: File | null;
    onConfirm: (blob: Blob) => void | Promise<void>;
    onCancel: () => void;
  }) => file ? (
    <div>
      <output data-testid="crop-file">{file.name}</output>
      <button type="button" onClick={() => onConfirm(new Blob(["x"], { type: "image/webp" }))}>套用裁切</button>
      <button type="button" onClick={onCancel}>放棄裁切</button>
    </div>
  ) : null,
}));

// jsdom 沒有捲動
Element.prototype.scrollIntoView = () => {};

const fetchMock = vi.fn();
const library = mediaLibraryFetch({ items: [libraryImage("b")] });
let uploads = 0;

beforeEach(() => {
  uploads = 0;
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return Response.json({ success: true, data: { src: `/api/files/up${++uploads}` } });
    if (url.endsWith("/source")) return new Response("original", { headers: { "Content-Type": "image/png" } });
    return library(url, init);
  });
});

function Panel({ cover = "" }) {
  const [coverImage, setCover] = useState(cover);
  const [alt, setAlt] = useState(cover ? "舊圖" : "");
  const noop = () => {};
  return (
    <UploadPermissionProvider canUpload>
      <output data-testid="cover">{coverImage}</output>
      <SettingsPanel type="ARTICLE" onTypeChange={noop} status="DRAFT" onStatusChange={noop} publishedAt=""
        onPublishedAtChange={noop} publishedAtPreview="" timeFormat="24h" onTimeFormatChange={noop}
        coverImage={coverImage} sharingCover={coverImage} onCoverChange={setCover} onCoverError={noop} coverImageAlt={alt} onCoverImageAltChange={setAlt}
        readingTime="" onReadingTimeChange={noop} featured={false} onFeaturedChange={noop} categories={[]} categoryIds={[]}
        onCategoryToggle={noop} tags={[]} tagIds={[]} onTagToggle={noop} seoTitle="" onSeoTitleChange={noop}
        seoDescription="" onSeoDescriptionChange={noop} ogImage="" onOgImageChange={noop} title="" slug=""
        excerpt="" estimatedReadingMinutes={1} />
    </UploadPermissionProvider>
  );
}

const fileInput = (container: HTMLElement) => container.querySelector<HTMLInputElement>('input[type="file"]')!;
const choose = (input: HTMLInputElement, name: string, type = "image/png") => userEvent.upload(input, new File(["x"], name, { type }));
const alt = () => screen.getByLabelText("封面替代文字");
const recrop = () => screen.getByRole("button", { name: "重新裁切" });
const lastUpload = () => fetchMock.mock.calls.filter(([, options]) => options?.method === "POST").at(-1)![1].body as FormData;
const confirmCrop = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "套用裁切" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "套用裁切" })).not.toBeInTheDocument());
};
const type = async (value: string) => {
  await userEvent.clear(alt());
  await userEvent.type(alt(), value);
};

describe("換封面時的替代文字", () => {
  it("GIF 直接上傳原檔，保留動畫且不開裁切視窗", async () => {
    const { container } = render(<Panel />);

    await choose(fileInput(container), "animation.gif", "image/gif");

    await waitFor(() => expect(screen.getByTestId("cover")).toHaveTextContent("/api/files/up1"));
    expect(screen.queryByRole("dialog", { name: "裁切圖片" })).not.toBeInTheDocument();
    const [, init] = fetchMock.mock.calls.find(([, options]) => options?.method === "POST")!;
    expect((init.body as FormData).get("file")).toMatchObject({ name: "animation.gif", type: "image/gif" });
  });

  it("上傳另一張圖時清空，同一張圖重新裁切時保留", async () => {
    const { container } = render(<Panel cover="/api/files/old" />);

    await choose(fileInput(container), "a.png");
    await confirmCrop();
    expect(alt()).toHaveValue("");
    expect(lastUpload().get("source")).toMatchObject({ name: "a.png", type: "image/png" });

    await type("A 圖");
    await userEvent.click(recrop());
    await confirmCrop();

    expect(screen.getByTestId("cover")).toHaveTextContent("/api/files/up2");
    expect(alt()).toHaveValue("A 圖");
    expect(lastUpload().get("sourceId")).toBe("up1");
    expect(lastUpload().has("source")).toBe(false);
  });

  it("從媒體庫換成另一張後，重新裁切的是新選的圖", async () => {
    const { container } = render(<Panel />);
    await choose(fileInput(container), "a.png");
    await confirmCrop();

    await userEvent.click(screen.getByRole("button", { name: "從媒體庫選擇封面" }));
    await userEvent.click(await within(screen.getByRole("dialog")).findByRole("button", { name: "b.png" }));

    await waitFor(() => expect(alt()).toHaveValue("b 的替代文字"));
    await userEvent.click(recrop());
    expect(await screen.findByTestId("crop-file")).toHaveTextContent("b");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/uploads/b/source", expect.anything());
  });

  it("選了新檔又放棄裁切時，重新裁切的是目前顯示的圖", async () => {
    const { container } = render(<Panel />);
    await choose(fileInput(container), "a.png");
    await confirmCrop();
    await type("A 圖");
    await choose(fileInput(container), "c.png");
    await userEvent.click(screen.getByRole("button", { name: "放棄裁切" }));

    await userEvent.click(recrop());
    expect(await screen.findByTestId("crop-file")).toHaveTextContent("up1");
    await confirmCrop();

    expect(alt()).toHaveValue("A 圖");
  });

  it.each([
    ["原圖已遺失", () => Response.json({ success: false, message: "找不到原圖" }, { status: 404 }), "找不到原圖"],
    ["連線中斷", () => { throw new TypeError("Failed to fetch"); }, "無法讀取原圖：無法連線，請檢查網路後再試"],
  ])("%s時說明原因，不開裁切視窗", async (_name, response, message) => {
    fetchMock.mockImplementation(async () => response());
    const onError = vi.fn();
    render(
      <UploadPermissionProvider canUpload>
        <CoverUploader purpose="cover" coverImage="/api/files/old" onCoverChange={vi.fn()} onError={onError} />
      </UploadPermissionProvider>,
    );

    await userEvent.click(recrop());

    await waitFor(() => expect(onError).toHaveBeenCalledWith(message));
    expect(screen.queryByTestId("crop-file")).not.toBeInTheDocument();
    expect(recrop()).toBeEnabled();
  });

  it("站外圖片不可重新裁切，顯示說明並連到按鈕", () => {
    render(
      <UploadPermissionProvider canUpload>
        <CoverUploader purpose="cover" coverImage="https://example.com/a.png" onCoverChange={vi.fn()} onError={vi.fn()} />
      </UploadPermissionProvider>,
    );

    const recropButton = screen.getByRole("button", { name: "重新裁切" });
    const description = screen.getByText("只有媒體庫的圖片可以重新裁切；要調整這張圖，請重新上傳原圖。");
    expect(recropButton).toBeDisabled();
    expect(recropButton).toHaveAttribute("aria-describedby", description.id);
    expect(description.id).not.toBe("");
  });
});

describe("移除封面後的焦點", () => {
  function Uploader({ canUpload, compact }: { canUpload: boolean; compact?: boolean }) {
    const [cover, setCover] = useState("/api/files/old");
    return (
      <UploadPermissionProvider canUpload={canUpload}>
        <CoverUploader compact={compact} label="圖片" purpose="cover" coverImage={cover} onCoverChange={setCover} onError={vi.fn()} />
      </UploadPermissionProvider>
    );
  }

  it.each([["一般", false], ["精簡", true]])("%s模式：焦點移到同一列可用的按鈕", async (_name, compact) => {
    render(<Uploader canUpload compact={compact} />);

    await userEvent.click(screen.getByRole("button", { name: /移除/ }));

    expect(document.activeElement?.tagName).toBe("BUTTON");
    expect(document.activeElement).toBeEnabled();
  });

  // 沒有上傳權限時上傳與媒體庫按鈕都不顯示，沒有其他按鈕可接手
  it.each([["一般", false], ["精簡", true]])("%s模式沒有上傳權限：焦點留在按鈕列", async (_name, compact) => {
    render(<Uploader canUpload={false} compact={compact} />);
    const remove = screen.getByRole("button", { name: /移除/ });
    const row = remove.parentElement;

    await userEvent.click(remove);

    expect(row).toHaveFocus();
  });
});

describe("首頁區塊換圖時的替代文字", () => {
  const sections = () => {
    const initial = structuredClone(DEFAULT_HOMEPAGE);
    Object.assign(initial.sections.find(({ key }) => key === "hero")!, { image: "/api/files/old", imageAlt: "舊圖" });
    return initial;
  };
  const renderHero = () => {
    render(
      <UploadPermissionProvider canUpload>
        <HomepageEditor initial={sections()} draft={null} publicRevision={1} canPublish categories={[]} posts={[]} />
      </UploadPermissionProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "編輯主視覺" }));
    return within(screen.getByRole("region", { name: "主視覺" }));
  };

  it("上傳另一張圖時清空，重新裁切時保留", async () => {
    const hero = renderHero();
    const input = screen.getByRole("region", { name: "主視覺" }).querySelector<HTMLInputElement>('input[type="file"]')!;

    await choose(input, "a.png");
    await confirmCrop();
    expect(hero.getByLabelText("圖片替代文字")).toHaveValue("");

    await userEvent.type(hero.getByLabelText("圖片替代文字"), "A 圖");
    await userEvent.click(hero.getByRole("button", { name: "重新裁切" }));
    await confirmCrop();
    expect(hero.getByLabelText("圖片替代文字")).toHaveValue("A 圖");
  });

  it.each([
    ["移除圖片", (hero: ReturnType<typeof renderHero>) => userEvent.click(hero.getByRole("button", { name: "移除封面" }))],
    ["改填網址", (hero: ReturnType<typeof renderHero>) => userEvent.type(hero.getByLabelText("主視覺圖片網址"), "x")],
  ])("%s時清空", async (_name, change) => {
    const hero = renderHero();

    await change(hero);

    expect(hero.getByLabelText("圖片替代文字")).toHaveValue("");
  });
});
