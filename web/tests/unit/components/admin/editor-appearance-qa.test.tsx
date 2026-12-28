/** 後台總驗「編輯器與外觀」組缺陷的回歸測試。 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminPostForm } from "@/components/admin/post-form";
import { CoverUploader } from "@/components/admin/post-form/cover-uploader";
import { RawHtmlField } from "@/components/admin/post-form/raw-html-field";
import { ModeSelector } from "@/components/admin/post-form/mode-selector";
import { TiptapEditor } from "@/components/admin/tiptap-editor";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { fetchMock, mockInitial } from "./post-form/fixtures";

vi.mock("next/navigation", async () => (await import("./post-form/mocks")).navigationMock);
vi.mock("react-easy-crop", async () => {
  const { useEffect } = await import("react");
  return {
    default: function Cropper({ onCropComplete }: { onCropComplete: (a: unknown, b: unknown) => void }) {
      useEffect(() => { onCropComplete({}, { x: 0, y: 0, width: 1, height: 1 }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
      return null;
    },
  };
});
vi.mock("@/components/admin/image-cropper-modal", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/admin/image-cropper-modal")>(),
  cropImageToBlob: async () => new Blob(["x"], { type: "image/jpeg" }),
}));
vi.mock("@/components/admin/post-form/utils", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/admin/post-form/utils")>(),
  getImageDimensions: async () => {
    // 瀏覽器在讀取檔案時停用上傳按鈕，焦點會落在 body
    (document.activeElement as HTMLElement).blur();
    return { width: 2000, height: 1200 };
  },
}));

const filled = { ...mockInitial, slug: "a", title: "標題甲", excerpt: "摘要", content: "<p>內文</p>" };

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const allowed = (ui: React.ReactElement) => render(<UploadPermissionProvider canUpload>{ui}</UploadPermissionProvider>);
const form = (props: Partial<React.ComponentProps<typeof AdminPostForm>> = {}) =>
  allowed(<AdminPostForm mode="create" initial={filled} categories={[]} tags={[]} {...props} />);

describe("D1 失敗訊息以紅色 alert 呈現", () => {

  it("儲存失敗時顯示紅色 alert 並保留輸入", async () => {
    fetchMock.mockResolvedValue(Response.json({ success: false, message: "伺服器錯誤" }, { status: 500 }));
    form();

    await userEvent.click(screen.getByRole("button", { name: "儲存" }));

    const alert = await screen.findByText("伺服器錯誤");
    expect(alert).toHaveAttribute("role", "alert");
    expect(alert).toHaveClass("text-danger");
    expect(screen.getByLabelText("標題")).toHaveValue("標題甲");
  });

  it("版本載入失敗時顯示紅色 alert", async () => {
    fetchMock.mockResolvedValue(Response.json({ success: false, message: "版本壞了" }, { status: 500 }));
    form({ mode: "edit", postId: "p1" });

    await userEvent.click(screen.getByRole("button", { name: "版本歷史" }));

    expect(await screen.findByText("版本壞了")).toHaveAttribute("role", "alert");
  });

  it("儲存成功訊息維持原狀，不是 alert", async () => {
    fetchMock.mockResolvedValue(Response.json({ success: true, data: {} }));
    form();

    await userEvent.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByText("儲存成功")).not.toHaveClass("text-danger");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("D2 確認流程關閉後的焦點", () => {

  it("取消類型轉換後焦點回到類型控制項", async () => {
    form({ mode: "edit", postId: "p1" });
    const select = screen.getByLabelText("類型");

    fireEvent.change(select, { target: { value: "CASE" } });
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "取消" }));

    expect(select).toHaveFocus();
  });

  it.each(["Escape", "取消"])("原始 HTML 切換確認以 %s 取消後焦點回到切換控制項", async (how) => {
    form({ initial: { ...filled, allowRawHtml: true, content: "<div>區塊</div>" } });
    const visual = screen.getByRole("radio", { name: "視覺編輯器" });
    await userEvent.click(visual);
    expect(screen.getByTestId("mode-switch-warning")).toBeInTheDocument();

    if (how === "Escape") {
      // 回傳 false 代表已 preventDefault，外層視窗不會跟著關閉
      expect(fireEvent.keyDown(visual, { key: "Escape" })).toBe(false);
    } else {
      await userEvent.click(within(screen.getByTestId("mode-switch-warning")).getByRole("button", { name: "取消" }));
    }

    expect(screen.queryByTestId("mode-switch-warning")).not.toBeInTheDocument();
    expect(visual).toHaveFocus();
  });
});

const chooseFile = async (container: HTMLElement) => {
  // userEvent.upload 會把焦點留在隱藏的檔案欄位；瀏覽器實際停在按鈕上
  fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]')!,
    { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
  await screen.findByRole("dialog");
};

describe("D3、D7 封面裁切視窗", () => {
  const uploader = (onError = vi.fn()) => allowed(<CoverUploader coverImage="" onCoverChange={vi.fn()} onError={onError} />);

  it.each(["取消", "Esc"])("以 %s 關閉後焦點回上傳封面", async (how) => {
    const { container } = uploader();
    await chooseFile(container);

    if (how === "取消") await userEvent.click(screen.getByRole("button", { name: "取消" }));
    else fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));

    await waitFor(() => expect(screen.getByRole("button", { name: "上傳封面" })).toHaveFocus());
  });

  it("上傳失敗時錯誤顯示在視窗內且可重試", async () => {
    const onError = vi.fn();
    fetchMock.mockImplementation(async () => Response.json({ success: false, message: "禁止存取" }, { status: 403 }));
    const { container } = uploader(onError);
    await chooseFile(container);

    await userEvent.click(screen.getByRole("button", { name: "套用並上傳" }));

    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("禁止存取");
    expect(within(dialog).getByRole("button", { name: "套用並上傳" })).toBeEnabled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("原始 HTML 插圖上傳失敗時錯誤顯示在視窗內", async () => {
    fetchMock.mockImplementation(async () => Response.json({ success: false, message: "禁止存取" }, { status: 403 }));
    const { container } = allowed(<RawHtmlField value="" onChange={vi.fn()} />);
    await chooseFile(container);

    await userEvent.click(screen.getByRole("button", { name: "套用並上傳" }));

    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("禁止存取");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});

describe("正方形封面", () => {
  it("顯示建議尺寸，裁切預設 1:1", async () => {
    const { container } = allowed(<CoverUploader square coverImage="" onCoverChange={vi.fn()} onError={vi.fn()} />);
    expect(screen.getByText(/建議尺寸 1040×1040（1:1）/)).toBeVisible();

    await chooseFile(container);

    expect(screen.getByRole("button", { name: "封面 1040×1040（1:1）" })).toHaveClass("border-primary");
  });

  it("其他圖片不顯示正方形建議，裁切預設維持橫式", async () => {
    const { container } = allowed(<CoverUploader coverImage="" onCoverChange={vi.fn()} onError={vi.fn()} />);
    expect(screen.queryByText(/建議尺寸 1040×1040/)).toBeNull();

    await chooseFile(container);

    expect(screen.getByRole("button", { name: "橫式 1200×630" })).toHaveClass("border-primary");
  });
});

describe("D7 沒有 uploads:write", () => {
  it("封面只保留移除，不顯示上傳與裁切", () => {
    const { container } = render(<CoverUploader coverImage="/api/files/a" onCoverChange={vi.fn()} onError={vi.fn()} />);

    expect(screen.queryByRole("button", { name: "上傳封面" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重新裁切" })).not.toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    expect(screen.getByRole("button", { name: "移除封面" })).toBeEnabled();
    expect(screen.getByRole("img", { name: "封面預覽" })).toBeInTheDocument();
  });

  it("原始 HTML 不顯示插入圖片", () => {
    const { container } = render(<RawHtmlField value="" onChange={vi.fn()} />);

    expect(screen.queryByRole("button", { name: "插入圖片" })).not.toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).toBeNull();
  });

  it("視覺編輯器工具列不顯示插入圖片", async () => {
    const { container } = render(<TiptapEditor value="<p>a</p>" onChange={vi.fn()} />);

    await screen.findByRole("button", { name: "粗體" });
    expect(screen.queryByRole("button", { name: "插入圖片" })).not.toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).toBeNull();
  });
});

describe("C-3 編輯模式切換的焦點框", () => {
  it("radio 取得鍵盤焦點時外層 label 有焦點框", () => {
    render(<ModeSelector mode="visual" onChange={vi.fn()} />);

    for (const radio of screen.getAllByRole("radio")) {
      expect(radio.closest("label")).toHaveClass("has-[:focus-visible]:outline");
    }
  });
});
