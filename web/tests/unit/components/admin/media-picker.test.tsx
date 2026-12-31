import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CoverUploader } from "@/components/admin/post-form/cover-uploader";
import { MediaPicker } from "@/components/admin/media-picker";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { mediaLibraryFetch, libraryImage } from "./media-library-fetch";

vi.mock("@/components/admin/post-form/utils", () => ({
  getImageDimensions: async (file: File) => file.name === "unknown.gif" ? Promise.reject(new Error("讀取失敗")) : file.name === "small.gif"
    ? { width: 480, height: 320 } : { width: 1200, height: 1200 },
}));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
vi.mock("next/image", () => ({ default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <img {...props} alt={props.alt} /> }));
vi.mock("@/components/admin/image-cropper-modal", () => ({
  ImageCropperModal: ({ file, error, frame = "auto", defaultRatio = "original", onConfirm, onCancel }: {
    file: File | null;
    error?: string | null;
    frame?: string;
    defaultRatio?: string;
    onConfirm: (blob: Blob) => void | Promise<void>;
    onCancel: () => void;
  }) => file ? (
    <div role="dialog" aria-label="裁切圖片" data-frame={frame} data-ratio={defaultRatio}>
      {error && <p role="alert">{error}</p>}
      <button type="button" onClick={() => onConfirm(new Blob(["cropped"], { type: "image/webp" }))}>套用並上傳</button>
      <button type="button" onClick={onCancel}>取消裁切</button>
    </div>
  ) : null,
}));

const onSelect = vi.fn();
const outerSubmit = vi.fn();
const outerKeyDown = vi.fn();

function renderPicker(canUpload = true) {
  return render(
    <UploadPermissionProvider canUpload={canUpload}>
      <form onSubmit={(event) => { event.preventDefault(); outerSubmit(); }} onKeyDown={outerKeyDown}>
        <MediaPicker purpose="cover" label="封面" onSelect={onSelect} />
      </form>
    </UploadPermissionProvider>,
  );
}
const trigger = () => screen.getByRole("button", { name: "從媒體庫選擇封面" });
async function open() {
  renderPicker();
  await userEvent.click(trigger());
  const dialog = within(screen.getByRole("dialog", { name: "選擇封面" }));
  await dialog.findByRole("button", { name: "a.png" });
  return dialog;
}
const listUrls = () => fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith("/api/uploads?"));

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockImplementation(mediaLibraryFetch());
});

describe("直接上傳封面 GIF", () => {
  const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
  const bytes = new Uint8Array([71, 73, 70, 0, 255]);
  async function upload(name = "small.gif") {
    const { container } = render(<UploadPermissionProvider canUpload>
      <CoverUploader purpose="cover" coverImage="" onCoverChange={onSelect} onError={vi.fn()} />
    </UploadPermissionProvider>);
    await userEvent.upload(container.querySelector("input[type=file]")!, new File([bytes], name, { type: "image/gif" }));
  }

  it("小圖確認後才上傳，保留檔名與位元組", async () => {
    await upload();
    expect(posts()).toHaveLength(0);
    expect(await screen.findByText(/目前尺寸 480×320.*建議尺寸 1080×1080/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "繼續上傳" }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith("/api/files/new", { sameImage: false }));
    expect(posts()).toHaveLength(1);
    const file = posts()[0][1].body.get("file") as File;
    expect(file.name).toBe("small.gif");
    const reader = new FileReader();
    const result = new Promise((resolve) => { reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer)); });
    reader.readAsArrayBuffer(file);
    expect(await result).toEqual(bytes);
  });

  it("取消小圖上傳不送出請求", async () => {
    await upload();
    await userEvent.click(await screen.findByRole("button", { name: "取消" }));
    expect(posts()).toHaveLength(0);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("讀不到尺寸仍可上傳", async () => {
    await upload("unknown.gif");
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
  });
});

describe("MediaPicker", () => {
  it("內文小圖只顯示建議尺寸，不須確認", async () => {
    render(<UploadPermissionProvider canUpload><MediaPicker purpose="content" onSelect={onSelect} /></UploadPermissionProvider>);
    expect(screen.getByText(/建議尺寸 1080×1080/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: /從媒體庫選擇/ }));
    await userEvent.upload(screen.getByLabelText("上傳新圖片"), new File(["gif"], "small.gif", { type: "image/gif" }));
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(screen.queryByText(/目前尺寸/)).toBeNull();
  });

  it.each([["sharing", "landscape"], ["content", "original"]] as const)("依用途 %s 預選上傳比例", async (purpose, ratio) => {
    render(<UploadPermissionProvider canUpload>
      <MediaPicker purpose={purpose} onSelect={onSelect} />
    </UploadPermissionProvider>);
    await userEvent.click(screen.getByRole("button", { name: /從媒體庫選擇/ }));
    await userEvent.upload(screen.getByLabelText("上傳新圖片"), new File(["x"], "new.png", { type: "image/png" }));
    expect(await screen.findByRole("dialog", { name: "裁切圖片" })).toHaveAttribute("data-ratio", ratio);
  });

  it("分享圖片提示單邊不足的原圖尺寸，仍可選用", async () => {
    render(<UploadPermissionProvider canUpload>
      <MediaPicker purpose="sharing" label="分享圖片" onSelect={onSelect} />
    </UploadPermissionProvider>);
    expect(screen.getByText(/建議尺寸 1200×630/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "從媒體庫選擇分享圖片" }));
    const button = await screen.findByRole("button", { name: "a.png" });
    const img = button.querySelector("img")!;
    Object.defineProperties(img, { naturalWidth: { value: 1200 }, naturalHeight: { value: 620 } });
    fireEvent.load(img);
    expect(screen.getByText(/目前尺寸 1200×620.*建議尺寸 1200×630/)).toBeVisible();
    await userEvent.click(button);
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
  });

  it("沒有上傳權限時不顯示，也不讀取清單", () => {
    expect(renderPicker(false).container.querySelector("form")).toBeEmptyDOMElement();

    expect(screen.queryByRole("button", { name: /從媒體庫選擇/ })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("只列出圖片，選用後帶入網址與目前的替代文字並回到開啟按鈕", async () => {
    const dialog = await open();
    expect(listUrls()[0]).toContain("type=image%2F");

    await userEvent.click(dialog.getByRole("button", { name: "a.png" }));

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ src: "/api/files/a", alt: "a 的替代文字" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it("以 Enter 搜尋，不觸發外層表單", async () => {
    const dialog = await open();

    await userEvent.type(dialog.getByRole("searchbox", { name: "搜尋圖片" }), "山{Enter}");

    await waitFor(() => expect(listUrls().at(-1)).toContain("q=%E5%B1%B1"));
    expect(outerSubmit).not.toHaveBeenCalled();
    expect(outerKeyDown).not.toHaveBeenCalledWith(expect.objectContaining({ key: "Enter" }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("換頁讀取下一頁，換搜尋條件回到第一頁", async () => {
    fetchMock.mockImplementation(mediaLibraryFetch({ totalPages: 2 }));
    const dialog = await open();

    await userEvent.click(dialog.getByRole("button", { name: "下一頁" }));
    await waitFor(() => expect(listUrls().at(-1)).toContain("page=2"));
    await userEvent.click(dialog.getByRole("button", { name: "上一頁" }));
    await waitFor(() => expect(listUrls().at(-1)).toContain("page=1"));
    await userEvent.click(await dialog.findByRole("button", { name: "下一頁" }));
    await userEvent.type(dialog.getByRole("searchbox", { name: "搜尋圖片" }), "x");
    await userEvent.click(dialog.getByRole("button", { name: "搜尋" }));

    await waitFor(() => expect(listUrls().at(-1)).toContain("page=1&q=x"));
  });

  it("上傳新圖片先裁切，確認後以原檔名上傳", async () => {
    const dialog = await open();

    await userEvent.upload(dialog.getByLabelText("上傳新圖片"), new File(["x"], "new.png", { type: "image/png" }));

    const cropDialog = await screen.findByRole("dialog", { name: "裁切圖片" });
    expect(onSelect).not.toHaveBeenCalled();
    expect(cropDialog).toHaveAttribute("data-ratio", "square");
    expect(cropDialog).toHaveAttribute("data-frame", "square");
    await userEvent.click(within(cropDialog).getByRole("button", { name: "套用並上傳" }));

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ src: "/api/files/new", alt: "" }));
    const [, init] = fetchMock.mock.calls.find(([, options]) => options?.method === "POST")!;
    expect(init.body.get("file")).toMatchObject({ name: "new.png", type: "image/webp" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("小張 GIF 可在尺寸提示後繼續上傳原檔", async () => {
    const dialog = await open();
    await userEvent.upload(dialog.getByLabelText("上傳新圖片"), new File(["gif"], "small.gif", { type: "image/gif" }));
    expect(await screen.findByText(/目前尺寸 480×320.*建議尺寸 1080×1080/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "繼續上傳" }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ src: "/api/files/new", alt: "" }));
  });

  it("GIF 直接上傳原檔，保留動畫且不開裁切視窗", async () => {
    const dialog = await open();

    await userEvent.upload(dialog.getByLabelText("上傳新圖片"), new File(["gif"], "animation.gif", { type: "image/gif" }));

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ src: "/api/files/new", alt: "" }));
    expect(screen.queryByRole("dialog", { name: "裁切圖片" })).not.toBeInTheDocument();
    const [, init] = fetchMock.mock.calls.find(([, options]) => options?.method === "POST")!;
    expect((init.body as FormData).get("file")).toMatchObject({ name: "animation.gif", type: "image/gif" });
  });

  it("取消裁切回到選擇器，不上傳也不選用", async () => {
    const dialog = await open();
    await userEvent.upload(dialog.getByLabelText("上傳新圖片"), new File(["x"], "new.png", { type: "image/png" }));

    await userEvent.click(within(await screen.findByRole("dialog", { name: "裁切圖片" })).getByRole("button", { name: "取消裁切" }));

    expect(await screen.findByRole("dialog", { name: "選擇封面" })).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/uploads", expect.objectContaining({ method: "POST" }));
  });

  it("上傳失敗時在裁切視窗顯示並可重試，不是圖片的檔案不上傳", async () => {
    const dialog = await open();
    const input = dialog.getByLabelText("上傳新圖片");

    await userEvent.upload(input, new File(["x"], "a.pdf", { type: "application/pdf" }), { applyAccept: false });
    expect(dialog.getByRole("alert")).toHaveTextContent("請選擇圖片檔案");
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, message: "檔案過大" }), { status: 413 }));
    await userEvent.upload(input, new File(["x"], "big.png", { type: "image/png" }));
    const cropDialog = await screen.findByRole("dialog", { name: "裁切圖片" });
    await userEvent.click(within(cropDialog).getByRole("button", { name: "套用並上傳" }));

    expect(await within(cropDialog).findByText("檔案過大")).toBeInTheDocument();
    await userEvent.click(within(cropDialog).getByRole("button", { name: "套用並上傳" }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ src: "/api/files/new", alt: "" }));
  });

  it("上傳裁切完成後，焦點回到開啟按鈕", async () => {
    // jsdom 不實作模態的 inert：裁切視窗還在時，瀏覽器不讓視窗外的元素取得焦點
    const focus = HTMLElement.prototype.focus;
    const inert = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, options) {
      const modal = document.querySelector('[role="dialog"][aria-label="裁切圖片"]');
      if (!modal || modal.contains(this)) focus.call(this, options);
    });
    onTestFinished(() => inert.mockRestore());
    const dialog = await open();
    await userEvent.upload(dialog.getByLabelText("上傳新圖片"), new File(["x"], "new.png", { type: "image/png" }));

    await userEvent.click(within(await screen.findByRole("dialog", { name: "裁切圖片" })).getByRole("button", { name: "套用並上傳" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger()).toHaveFocus();
  });

  /** 讓下一個請求停住，回傳放行它的函式。 */
  function holdNext() {
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const respond = mediaLibraryFetch({ items: [libraryImage("late")], totalPages: 3 });
    fetchMock.mockImplementationOnce(async (url: string, init?: RequestInit) => {
      await gate;
      return respond(url, init);
    });
    return () => release();
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("快速換頁時忽略較早請求晚到的回應", async () => {
    fetchMock.mockImplementation(mediaLibraryFetch({ totalPages: 3 }));
    const dialog = await open();
    const release = holdNext();
    await userEvent.click(dialog.getByRole("button", { name: "下一頁" }));
    await userEvent.type(dialog.getByRole("searchbox", { name: "搜尋圖片" }), "x{Enter}");
    await dialog.findByRole("button", { name: "a.png" });

    release();
    await settle();

    expect(dialog.queryByRole("button", { name: "late.png" })).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "a.png" })).toBeInTheDocument();
  });

  it.each([
    ["確認圖片", async (dialog: Awaited<ReturnType<typeof open>>, hold: () => () => void) => {
      fetchMock.mockImplementation(mediaLibraryFetch());
      const release = hold();
      await userEvent.click(dialog.getByRole("button", { name: "a.png" }));
      return release;
    }],
    ["上傳", async (dialog: Awaited<ReturnType<typeof open>>, hold: () => () => void) => {
      const release = hold();
      await userEvent.upload(dialog.getByLabelText("上傳新圖片"), new File(["x"], "n.png", { type: "image/png" }));
      await userEvent.click(within(await screen.findByRole("dialog", { name: "裁切圖片" })).getByRole("button", { name: "套用並上傳" }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/uploads", expect.objectContaining({ method: "POST" })));
      return release;
    }],
  ])("%s的回應在關閉後才到，不寫入欄位", async (_name, start) => {
    const dialog = await open();
    const release = await start(dialog, () => {
      let resolve = () => {};
      const gate = new Promise<void>((done) => { resolve = done; });
      const respond = mediaLibraryFetch();
      fetchMock.mockImplementationOnce(async (url: string, init?: RequestInit) => {
        await gate;
        return respond(url, init);
      });
      return () => resolve();
    });
    await userEvent.click(screen.getByRole("button", { name: "取消" }));

    release();
    await settle();

    expect(onSelect).not.toHaveBeenCalled();
  });

  it("確認圖片時只讀媒體資料，不掃描引用", async () => {
    const dialog = await open();

    await userEvent.click(dialog.getByRole("button", { name: "a.png" }));

    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith("/api/uploads/a?view=metadata", expect.anything());
  });

  it.each([
    ["按取消", () => userEvent.click(screen.getByRole("button", { name: "取消" }))],
    ["按 Esc", () => userEvent.keyboard("{Escape}")],
  ])("%s時不改值，焦點回到開啟按鈕", async (_name, close) => {
    await open();

    await close();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
    expect(trigger()).toHaveFocus();
  });

  it("取消檔案選取視窗不關閉選擇器", async () => {
    const dialog = await open();

    fireEvent(dialog.getByLabelText("上傳新圖片"), new Event("cancel", { bubbles: true, cancelable: true }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("選用的圖片剛被刪除時不寫入，提示重新選圖並更新清單", async () => {
    fetchMock.mockImplementation(mediaLibraryFetch({ deleted: ["a"] }));
    const dialog = await open();
    const loads = listUrls().length;

    await userEvent.click(dialog.getByRole("button", { name: "a.png" }));

    expect(await dialog.findByRole("alert")).toHaveTextContent("已被刪除，請重新選圖");
    expect(onSelect).not.toHaveBeenCalled();
    await waitFor(() => expect(listUrls().length).toBeGreaterThan(loads));
  });

  it("讀取失敗時顯示原因並可重試", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ success: false, message: "讀取失敗了" }), { status: 500 }));
    renderPicker();
    await userEvent.click(trigger());

    expect(await screen.findByRole("alert")).toHaveTextContent("讀取失敗了");
    await userEvent.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByRole("button", { name: "a.png" })).toBeInTheDocument();
  });

  it.each([
    ["", "媒體庫尚無圖片"],
    ["x", "找不到符合的圖片"],
  ])("搜尋 %j 沒有結果時說明「%s」", async (query, message) => {
    fetchMock.mockImplementation(mediaLibraryFetch({ items: [] }));
    renderPicker();
    await userEvent.click(trigger());
    if (query) await userEvent.type(screen.getByRole("searchbox", { name: "搜尋圖片" }), `${query}{Enter}`);

    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("站外網址不載入預覽", async () => {
    fetchMock.mockImplementation(mediaLibraryFetch({ items: [{ ...libraryImage("a"), src: "https://evil.example/a.png" }] }));
    const dialog = await open();

    expect(dialog.getByRole("button", { name: "a.png" }).querySelector("img")).toBeNull();
  });
});
