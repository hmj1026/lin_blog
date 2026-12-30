import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ImageCropperModal } from "@/components/admin/image-cropper-modal";
import { RawHtmlField } from "@/components/admin/post-form/raw-html-field";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";

// Vitest 4 轉換預覽網址時會讀取 jsdom 31 已移除的 Blob 私有欄位。
vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:http://localhost/preview");

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

// Mock clipboard
const writeTextMock = vi.fn();
Object.assign(navigator, {
  clipboard: { writeText: writeTextMock },
});

// Mock ImageCropperModal，以 Blob 代表元件已完成裁切輸出。
vi.mock("@/components/admin/image-cropper-modal", () => ({
  ImageCropperModal: ({ file, defaultRatio, frame, error, onConfirm, onCancel }: React.ComponentProps<typeof ImageCropperModal>) => {
    return file ? (
      <div data-testid="crop-modal" data-ratio={defaultRatio} data-frame={frame}>
        {error ? <p role="alert">{error}</p> : null}
        <button
          data-testid="crop-confirm"
          onClick={() => onConfirm(new Blob(["cropped"], { type: "image/webp" }))}
        >
          套用
        </button>
        <button data-testid="crop-cancel" onClick={onCancel}>
          取消
        </button>
      </div>
    ) : null;
  },
}));

async function uploadAndCrop(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]');
  if (!input) throw new Error("File input not found");
  const file = new File(["dummy"], "test.png", { type: "image/png" });
  await userEvent.upload(input as HTMLElement, file);
  await waitFor(() => {
    expect(screen.getByTestId("crop-modal")).toBeInTheDocument();
  });
    expect(screen.getByTestId("crop-modal")).toHaveAttribute("data-ratio", "original");
    expect(screen.getByTestId("crop-modal")).toHaveAttribute("data-frame", "auto");
  await userEvent.click(screen.getByTestId("crop-confirm"));
}

const Uploader = ({ children }: { children: React.ReactNode }) => (
  <UploadPermissionProvider canUpload>{children}</UploadPermissionProvider>
);

describe("RawHtmlField", () => {
  const onChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the raw textarea bound to value", () => {
    render(<RawHtmlField value="<p>hi</p>" onChange={onChange} />, { wrapper: Uploader });
    expect(screen.getByTestId("raw-html-editor")).toHaveValue("<p>hi</p>");
  });

  it("exposes an accessible name for the raw HTML textarea", () => {
    render(<RawHtmlField value="" onChange={onChange} />, { wrapper: Uploader });
    expect(screen.getByRole("textbox", { name: /原始 HTML/ })).toBe(
      screen.getByTestId("raw-html-editor")
    );
  });

  it("shows alt input, preview, and insert/copy controls after a successful upload", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { src: "/api/files/abc123" } }),
    });

    const { container } = render(<RawHtmlField value="" onChange={onChange} />, { wrapper: Uploader });
    await uploadAndCrop(container);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/uploads", expect.any(Object));
    });

    expect(screen.getByLabelText(/alt|替代文字/i)).toBeInTheDocument();
    const preview = screen.getByRole("img");
    expect(preview).toHaveAttribute("src", "/api/files/abc123");
    expect(preview).toHaveClass("object-contain");
    expect(screen.getByRole("button", { name: "插入到游標" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "複製圖片網址" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "複製 <img> 標籤" })).toBeInTheDocument();
  });

  it("inserts the escaped <img> fragment at the caret and calls onChange", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { src: "/api/files/abc123" } }),
    });

    const { container } = render(<RawHtmlField value="AABB" onChange={onChange} />, { wrapper: Uploader });
    await uploadAndCrop(container);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "插入到游標" })).toBeInTheDocument();
    });

    const textarea = screen.getByTestId("raw-html-editor") as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(2, 2);

    const altInput = screen.getByLabelText(/alt|替代文字/i);
    await userEvent.type(altInput, "貓咪");

    await userEvent.click(screen.getByRole("button", { name: "插入到游標" }));

    expect(onChange).toHaveBeenCalledWith(
      'AA<img src="/api/files/abc123" alt="貓咪" />BB'
    );
  });

  it("copies the relative image URL to the clipboard", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { src: "/api/files/abc123" } }),
    });

    const { container } = render(<RawHtmlField value="" onChange={onChange} />, { wrapper: Uploader });
    await uploadAndCrop(container);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "複製圖片網址" })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "複製圖片網址" }));

    expect(writeTextMock).toHaveBeenCalledWith("/api/files/abc123");
  });

  it("copies the <img> tag fragment to the clipboard", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { src: "/api/files/abc123" } }),
    });

    const { container } = render(<RawHtmlField value="" onChange={onChange} />, { wrapper: Uploader });
    await uploadAndCrop(container);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "複製 <img> 標籤" })).toBeInTheDocument();
    });

    const altInput = screen.getByLabelText(/alt|替代文字/i);
    await userEvent.type(altInput, "貓咪");

    await userEvent.click(screen.getByRole("button", { name: "複製 <img> 標籤" }));

    expect(writeTextMock).toHaveBeenCalledWith(
      '<img src="/api/files/abc123" alt="貓咪" />'
    );
  });

  it("shows an error and does not call onChange when the upload fails", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ success: false, message: "上傳失敗" }),
    });

    const { container } = render(<RawHtmlField value="unchanged" onChange={onChange} />, { wrapper: Uploader });
    await uploadAndCrop(container);

    await waitFor(() => {
      expect(screen.getByText("上傳失敗")).toBeInTheDocument();
    });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "插入到游標" })).not.toBeInTheDocument();
    expect(screen.getByTestId("crop-modal")).toBeInTheDocument();
  });

  it("直接上傳 GIF 原檔，不開啟裁切視窗", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { src: "/api/files/animated" } }),
    });
    const { container } = render(<RawHtmlField value="" onChange={onChange} />, { wrapper: Uploader });
    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error("File input not found");

    await userEvent.upload(input as HTMLElement, new File(["gif"], "animation.gif", { type: "image/gif" }));

    expect(await screen.findByRole("button", { name: "插入到游標" })).toBeInTheDocument();
    expect(screen.queryByTestId("crop-modal")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/uploads", expect.objectContaining({ method: "POST" }));
  });

  it("GIF 上傳失敗時在編輯器顯示安全錯誤", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("network down"));
    const { container } = render(<RawHtmlField value="" onChange={onChange} />, { wrapper: Uploader });
    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error("File input not found");

    await userEvent.upload(input as HTMLElement, new File(["gif"], "animation.gif", { type: "image/gif" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("上傳失敗：無法連線，請檢查網路後再試");
    expect(screen.queryByTestId("crop-modal")).not.toBeInTheDocument();
  });

  it("shows a copy-failed message and leaves value unchanged when clipboard write rejects", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { src: "/api/files/abc123" } }),
    });
    writeTextMock.mockRejectedValueOnce(new Error("denied"));

    const { container } = render(<RawHtmlField value="unchanged" onChange={onChange} />, { wrapper: Uploader });
    await uploadAndCrop(container);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "複製圖片網址" })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "複製圖片網址" }));

    await waitFor(() => {
      expect(screen.getByText(/複製失敗/)).toBeInTheDocument();
    });

    expect(onChange).not.toHaveBeenCalled();
  });
});

it("空白不能預覽，失敗可重試並使用目前目錄設定，不變更原文", async () => {
  const onChange = vi.fn();
  const view = render(<RawHtmlField value=" " onChange={onChange} />, { wrapper: Uploader });
  const trigger = screen.getByRole("button", { name: "預覽" });
  expect(trigger).toBeDisabled();
  view.rerender(<RawHtmlField value="原文" onChange={onChange} showRawHtmlToc />);
  fetchMock.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(Response.json({
    success: true,
    data: { html: "處理後", tocItems: ["甲", "乙"].map(id => ({ id, text: id, level: 2 })) },
  }));
  await userEvent.click(trigger);
  expect(await screen.findByRole("alert")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "重試" }));
  expect(fetchMock).toHaveBeenCalledWith("/api/content/preview", expect.objectContaining({
    method: "POST", body: JSON.stringify({ html: "原文" }),
  }));
  expect(await screen.findByRole("navigation", { name: "目錄" })).toBeVisible();
  expect(screen.getByTitle("post-content").getAttribute("srcdoc")).toContain("處理後");
  expect(onChange).not.toHaveBeenCalled();
});

it("關閉後忽略晚到的回應，不影響下次預覽", async () => {
  let finish!: (response: Response) => void;
  const late = new Promise<Response>(resolve => { finish = resolve; });
  const response = (html: string) => Response.json({ success: true, data: { html, tocItems: [] } });
  fetchMock.mockReturnValueOnce(late).mockResolvedValueOnce(response("新內容"));
  render(<RawHtmlField value="內容" onChange={vi.fn()} />, { wrapper: Uploader });
  const trigger = screen.getByRole("button", { name: "預覽" });
  await userEvent.click(trigger);
  expect(screen.getByRole("status")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  expect(trigger).toHaveFocus();
  await userEvent.click(trigger);
  const frame = await screen.findByTitle("post-content");
  finish(response("舊內容"));
  await late;
  expect(frame.getAttribute("srcdoc")).toContain("新內容");
});
