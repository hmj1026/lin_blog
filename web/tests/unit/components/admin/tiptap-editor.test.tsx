import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TiptapEditor } from "@/components/admin/tiptap-editor";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import type { ImageCropperModal } from "@/components/admin/image-cropper-modal";

// Vitest 4 轉換預覽網址時會讀取 jsdom 31 已移除的 Blob 私有欄位。
vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:http://localhost/preview");

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

// Mock window.prompt
const promptMock = vi.fn();
vi.stubGlobal("prompt", promptMock);

// Mock Tiptap
const mockChain = {
  focus: vi.fn().mockReturnThis(),
  toggleBold: vi.fn().mockReturnThis(),
  toggleItalic: vi.fn().mockReturnThis(),
  toggleUnderline: vi.fn().mockReturnThis(),
  toggleStrike: vi.fn().mockReturnThis(),
  toggleHeading: vi.fn().mockReturnThis(),
  toggleBulletList: vi.fn().mockReturnThis(),
  toggleOrderedList: vi.fn().mockReturnThis(),
  toggleBlockquote: vi.fn().mockReturnThis(),
  setLink: vi.fn().mockReturnThis(),
  unsetLink: vi.fn().mockReturnThis(),
  setImage: vi.fn().mockReturnThis(),
  command: vi.fn().mockReturnThis(),
  scrollIntoView: vi.fn().mockReturnThis(),
  setTextAlign: vi.fn().mockReturnThis(),
  setHorizontalRule: vi.fn().mockReturnThis(),
  run: vi.fn(),
};

const mockCommands = {
  setContent: vi.fn(),
};

const mockEditor = {
  getHTML: vi.fn().mockReturnValue("<p>Initial Content</p>"),
  getAttributes: vi.fn().mockReturnValue({}),
  chain: vi.fn().mockReturnValue(mockChain),
  commands: mockCommands,
  view: { focus: vi.fn() },
  isEditable: true,
};

vi.mock("@tiptap/react", () => ({
  useEditor: () => mockEditor,
  EditorContent: () => <div data-testid="editor-content" />,
}));

vi.mock("@tiptap/starter-kit", () => ({ default: { configure: vi.fn() } }));
vi.mock("tiptap-extension-resize-image", () => ({ default: { extend: () => ({ configure: vi.fn() }) } }));
vi.mock("@tiptap/extension-text-align", () => ({ default: { configure: vi.fn() } }));

// Mock ImageCropperModal，以 Blob 代表元件已完成裁切輸出。
vi.mock("@/components/admin/image-cropper-modal", () => ({
  ImageCropperModal: ({ file, defaultRatio, frame, error, onConfirm, onCancel }: React.ComponentProps<typeof ImageCropperModal>) => {
    return file ? <div data-testid="crop-modal" data-ratio={defaultRatio} data-frame={frame}>
      {error ? <p role="alert">{error}</p> : null}
      <button data-testid="crop-confirm" onClick={() => onConfirm(new Blob(["cropped"], { type: "image/webp" }))}>套用</button>
      <button data-testid="crop-cancel" onClick={onCancel}>取消</button>
    </div> : null;
  },
}));

const Uploader = ({ children }: { children: React.ReactNode }) => (
  <UploadPermissionProvider canUpload>{children}</UploadPermissionProvider>
);

describe("TiptapEditor", () => {
  const onChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockEditor.getHTML.mockReturnValue("<p>Initial Content</p>");
  });

  it("renders editor and toolbar with icon buttons", () => {
    render(<TiptapEditor value="<p>Initial Content</p>" onChange={onChange} />, { wrapper: Uploader });
    expect(screen.getByTestId("editor-content")).toBeInTheDocument();
    // 圖示按鈕應使用 aria-label
    expect(screen.getByRole("button", { name: "粗體" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "視覺內容原始碼" })).toBeInTheDocument();
    for (const name of ["粗體", "視覺內容原始碼"]) {
      expect(screen.getByRole("button", { name })).toHaveClass("size-9", "p-2!");
    }
    expect(screen.getByRole("button", { name: "斜體" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "底線" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "刪除線" })).toBeInTheDocument();
  });

  it("executes formatting commands", async () => {
    render(<TiptapEditor value="<p>Initial Content</p>" onChange={onChange} />, { wrapper: Uploader });

    await userEvent.click(screen.getByRole("button", { name: "粗體" }));
    expect(mockChain.toggleBold).toHaveBeenCalled();
    expect(mockChain.run).toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "H2" }));
    expect(mockChain.toggleHeading).toHaveBeenCalledWith({ level: 2 });
  });

  it("toggles the internal 視覺內容原始碼 source view", async () => {
    render(<TiptapEditor value="<p>Initial Content</p>" onChange={onChange} />, { wrapper: Uploader });

    // Switch to source-view mode
    await userEvent.click(screen.getByRole("button", { name: "視覺內容原始碼" }));
    expect(screen.getByRole("textbox")).toHaveValue("<p>Initial Content</p>");
    expect(screen.queryByTestId("editor-content")).not.toBeInTheDocument();

    // Edit source
    await userEvent.clear(screen.getByRole("textbox"));
    await userEvent.type(screen.getByRole("textbox"), "<p>New Content</p>");

    // 尚未切回視覺模式也已回報，離開時才能提醒未儲存
    expect(onChange).toHaveBeenCalled();

    // Switch back to Visual mode
    await userEvent.click(screen.getByRole("button", { name: "視覺內容原始碼" }));

    // Should update editor content
    expect(mockCommands.setContent).toHaveBeenCalledWith("<p>New Content</p>", expect.anything());
    // Should call onChange with new content (simulated)
    // In component: onChange(editor.getHTML()) is called inside logic?
    // Actually: editor.commands.setContent is called.
    // The component depends on `onUpdate` from Tiptap to call `onChange`.
    // Since we mocked useEditor, `onUpdate` won't be called automatically by setContent unless we simulate it or check setContent args.
    // The test verifies `setContent` is called, which is correct for the component logic.
  });

  it("labels the source-view control distinctly from the article-level raw HTML mode naming", () => {
    render(<TiptapEditor value="<p>Initial Content</p>" onChange={onChange} />, { wrapper: Uploader });
    expect(screen.getByRole("button", { name: "視覺內容原始碼" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "HTML" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "原始 HTML" })).not.toBeInTheDocument();
  });

  it("handles image upload with crop modal", async () => {
    const { container } = render(<TiptapEditor value="" onChange={onChange} />, { wrapper: Uploader });
    
    // Use container to find the hidden input since it's not accessible via label
    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error("File input not found");

    const file = new File(["dummy"], "test.png", { type: "image/png" });
    
    // Mock successful upload response
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { src: "/uploads/test.png" } }),
    });

    // 選擇圖片應顯示裁切模態框
    await userEvent.upload(input as HTMLElement, file);

    await waitFor(() => {
      expect(screen.getByTestId("crop-modal")).toBeInTheDocument();
    });
    expect(screen.getByTestId("crop-modal")).toHaveAttribute("data-ratio", "original");
    expect(screen.getByTestId("crop-modal")).toHaveAttribute("data-frame", "auto");

    // 點擊套用按鈕確認裁切
    await userEvent.click(screen.getByTestId("crop-confirm"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/uploads", expect.any(Object));
    });
    
    expect(mockChain.setImage).toHaveBeenCalledWith({ src: "/uploads/test.png", alt: "test.png" });
  });

  it("上傳失敗時保留裁切視窗並顯示錯誤", async () => {
    const { container } = render(<TiptapEditor value="" onChange={onChange} />, { wrapper: Uploader });
    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error("File input not found");

    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ success: false, message: "上傳失敗" }),
    });
    await userEvent.upload(input as HTMLElement, new File(["dummy"], "broken.png", { type: "image/png" }));
    await userEvent.click(screen.getByTestId("crop-confirm"));

    expect(await screen.findByRole("alert")).toHaveTextContent("上傳失敗");
    expect(screen.getByTestId("crop-modal")).toBeInTheDocument();
    expect(mockChain.setImage).not.toHaveBeenCalled();
  });

  it("直接上傳 GIF 並插入原檔，不開啟裁切視窗", async () => {
    const { container } = render(<TiptapEditor value="" onChange={onChange} />, { wrapper: Uploader });
    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error("File input not found");

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { src: "/uploads/animation.gif" } }),
    });
    await userEvent.upload(input as HTMLElement, new File(["gif"], "animation.gif", { type: "image/gif" }));

    await waitFor(() => expect(mockChain.setImage).toHaveBeenCalledWith({
      src: "/uploads/animation.gif",
      alt: "animation.gif",
    }));
    expect(screen.queryByTestId("crop-modal")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/uploads", expect.objectContaining({ method: "POST" }));
  });

  it("GIF 上傳失敗時在編輯器顯示錯誤，重新選檔後可成功插入", async () => {
    const { container } = render(<TiptapEditor value="" onChange={onChange} />, { wrapper: Uploader });
    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error("File input not found");

    fetchMock.mockRejectedValueOnce(new TypeError("network down")).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { src: "/uploads/animation.gif" } }),
    });
    await userEvent.upload(input as HTMLElement, new File(["gif"], "animation.gif", { type: "image/gif" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("圖片上傳失敗：無法連線，請檢查網路後再試");
    expect(screen.queryByTestId("crop-modal")).not.toBeInTheDocument();

    await userEvent.upload(input as HTMLElement, new File(["gif"], "animation.gif", { type: "image/gif" }));
    await waitFor(() => expect(mockChain.setImage).toHaveBeenCalledWith({
      src: "/uploads/animation.gif",
      alt: "animation.gif",
    }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("handles link insertion", async () => {
    render(<TiptapEditor value="" onChange={onChange} />, { wrapper: Uploader });
    
    promptMock.mockReturnValue("https://example.com");
    await userEvent.click(screen.getByRole("button", { name: "連結" }));
    
    expect(mockChain.setLink).toHaveBeenCalledWith({ href: "https://example.com" });
  });

  it("toggles underline", async () => {
    render(<TiptapEditor value="" onChange={onChange} />, { wrapper: Uploader });
    await userEvent.click(screen.getByRole("button", { name: "底線" }));
    expect(mockChain.toggleUnderline).toHaveBeenCalled();
  });

  it("toggles strikethrough", async () => {
    render(<TiptapEditor value="" onChange={onChange} />, { wrapper: Uploader });
    await userEvent.click(screen.getByRole("button", { name: "刪除線" }));
    expect(mockChain.toggleStrike).toHaveBeenCalled();
  });

  it("sets text alignment", async () => {
    render(<TiptapEditor value="" onChange={onChange} />, { wrapper: Uploader });
    await userEvent.click(screen.getByRole("button", { name: "置中" }));
    expect(mockChain.setTextAlign).toHaveBeenCalledWith("center");
  });

  it("inserts horizontal rule", async () => {
    render(<TiptapEditor value="" onChange={onChange} />, { wrapper: Uploader });
    await userEvent.click(screen.getByRole("button", { name: "分隔線" }));
    expect(mockChain.setHorizontalRule).toHaveBeenCalled();
  });
});
