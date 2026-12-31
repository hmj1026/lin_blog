import { StrictMode } from "react";
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ImageCropperModal } from "@/components/admin/image-cropper-modal";
import { loadCrop, mockCropBrowser } from "./crop-fixture";

const props = {
  file: new File([], "a.jpg", { type: "image/jpeg" }),
  defaultRatio: "landscape", frame: "square", onCancel: vi.fn(), onConfirm: vi.fn(),
} as const;
let draw: ReturnType<typeof mockCropBrowser>;
beforeEach(() => { vi.clearAllMocks(); draw = mockCropBrowser(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("沒有檔案時關閉，換檔與重開時只使用有效網址", async () => {
  const modal = (file: File | null) => <StrictMode><ImageCropperModal {...props} file={file} /></StrictMode>;
  const view = render(modal(null));
  expect(screen.queryByText("裁切圖片")).toBeNull();
  view.rerender(modal(props.file));
  expect(await screen.findByText("裁切圖片")).toBeVisible();
  const src = () => screen.getByTestId("crop-stage").querySelector("img")!.src;
  const first = src();
  expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(first);
  view.rerender(modal(new File([], "b.png")));
  await screen.findByTestId("crop-stage");
  expect(src()).not.toBe(first);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(first);
  const second = src();
  view.rerender(modal(null));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(second);
  view.rerender(modal(props.file));
  await screen.findByTestId("crop-stage");
  expect(src()).not.toBe(first);
  await userEvent.click(screen.getByText("取消"));
  expect(props.onCancel).toHaveBeenCalledOnce();
});

it.each([
  ["原始比例", 1600, 1200], ["自由", 1600, 840], ["正方形（1:1）", 1080, 1080],
  ["頁首橫幅（1600×920）", 1600, 920], ["4:3", 1200, 900],
  ["橫式（1200×630）", 1200, 630], ["16:9", 1280, 720], ["4:5", 960, 1200],
] as const)("「%s」輸出符合裁切框與預覽", async (label, width, height) => {
  render(<ImageCropperModal {...props} />);
  expect(await screen.findByText("套用並上傳")).toBeDisabled();
  await loadCrop();
  expect(screen.getByTestId("crop-output-size")).toHaveTextContent("1200×630");
  await userEvent.click(screen.getByText(label));
  expect(screen.getByTestId("crop-output-size")).toHaveTextContent(`${width}×${height}`);
  await userEvent.click(screen.getByText("套用並上傳"));
  expect(props.onConfirm).toHaveBeenCalledWith(expect.objectContaining({ type: "image/jpeg" }));
  const [, , , w, h, , , outW, outH] = draw.mock.calls[0];
  expect([outW, outH]).toEqual([width, height]);
  expect(w / h).toBeCloseTo(width / height, 2);
});

it("自由保留縮放，重選固定比例重設，最小為一倍", async () => {
  render(<ImageCropperModal {...props} />);
  await loadCrop();
  const zoom = (value: string) => fireEvent.change(screen.getByLabelText("縮放"), { target: { value } });
  zoom("2");
  await screen.findByText("2.00x");
  await userEvent.click(screen.getByText("自由"));
  expect(screen.getByText("2.00x")).toBeVisible();
  zoom("0.5");
  await screen.findByText("1.00x");
  await userEvent.click(screen.getByText("16:9"));
  zoom("3");
  await screen.findByText("3.00x");
  await userEvent.click(screen.getByText("16:9"));
  expect(screen.getByText("1.00x")).toBeVisible();
});

it("輸入寬高可精確輸出 900×500，按 Enter 套用；無效值恢復原值", async () => {
  render(<ImageCropperModal {...props} defaultRatio="free" />);
  await loadCrop();
  const width = screen.getByLabelText("裁切寬度（px）");
  const height = screen.getByLabelText("裁切高度（px）");
  await userEvent.clear(width);
  await userEvent.type(width, "900{Enter}");
  await userEvent.clear(height);
  await userEvent.type(height, "500");
  await userEvent.tab();
  expect(await screen.findByText("輸出尺寸 900×500")).toBeVisible();

  await userEvent.clear(width);
  await userEvent.tab();
  expect(width).toHaveValue(900);

  await userEvent.click(screen.getByText("套用並上傳"));
  const [, , , w, h, , , outW, outH] = draw.mock.calls[0];
  expect([Math.round(w), Math.round(h), outW, outH]).toEqual([900, 500, 900, 500]);
});

it("可略過裁切直接上傳；讀不到圖片時仍可使用", async () => {
  const onSkip = vi.fn();
  render(<ImageCropperModal {...props} onSkip={onSkip} />);
  fireEvent.error((await screen.findByTestId("crop-stage")).querySelector("img")!);
  await userEvent.click(screen.getByText("不裁切，直接上傳"));
  expect(onSkip).toHaveBeenCalledOnce();
  expect(props.onConfirm).not.toHaveBeenCalled();
});

it("讀不到圖片時禁止套用", async () => {
  render(<ImageCropperModal {...props} />);
  fireEvent.error((await screen.findByTestId("crop-stage")).querySelector("img")!);
  expect(screen.getByText("無法讀取這張圖片，請換一張。")).toBeVisible();
  expect(screen.getByText("套用並上傳")).toBeDisabled();
});

it("輸出失敗可重試，透明圖片使用 WebP", async () => {
  render(<ImageCropperModal {...props} file={new File([], "a.png", { type: "image/png" })} />);
  await loadCrop();
  vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementationOnce(cb => cb(null));
  await userEvent.click(screen.getByText("套用並上傳"));
  expect(screen.getByText("圖片處理失敗，請重試。")).toBeVisible();
  await userEvent.click(screen.getByText("套用並上傳"));
  expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenLastCalledWith(expect.any(Function), "image/webp", 0.92);
});

it("同一檔案重開時不載入已釋放的網址", async () => {
  const view = render(<ImageCropperModal {...props} />);
  const first = (await screen.findByTestId("crop-stage")).querySelector("img")!.src;
  view.rerender(<ImageCropperModal {...props} file={null} />);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(first);
  const assignments = vi.spyOn(HTMLImageElement.prototype, "src", "set");
  view.rerender(<ImageCropperModal {...props} />);
  await screen.findByTestId("crop-stage");
  expect(assignments).not.toHaveBeenCalledWith(first);
});

it("第一指已開始拖曳時，第二指仍可啟動雙指縮放", async () => {
  render(<ImageCropperModal {...props} />);
  await loadCrop();
  const selection = screen.getByTestId("crop-selection");
  const stage = screen.getByTestId("crop-stage");
  fireEvent.pointerDown(selection, { pointerType: "touch", isPrimary: true, clientX: 100, clientY: 100 });
  await waitFor(() => expect(selection).toHaveAttribute("data-dragging"));
  const touches = (x: number) => [{ clientX: 100, clientY: 100 }, { clientX: x, clientY: 100 }];
  fireEvent.touchStart(stage, { touches: touches(200) });
  await waitFor(() => expect(selection).not.toHaveAttribute("data-dragging"));
  fireEvent.touchMove(stage, { touches: touches(250) });
  await screen.findByText("2.25x");
  fireEvent.touchEnd(stage, { touches: [] });
});

it("八個把手貼邊時仍有完整觸控區，預覽顯示圓形圖框與補底色提示", async () => {
  render(<ImageCropperModal {...props} defaultRatio="original" frame="circle" />);
  await loadCrop();
  const preview = screen.getByTestId("crop-preview");
  expect(preview).toHaveClass("rounded-full");
  expect(preview.querySelector("img")!.src).toBe(screen.getByTestId("crop-stage").querySelector("img")!.src);
  expect(screen.getByText("前台會以底色補滿空白處")).toBeVisible();
  expect(screen.getAllByTestId(/^crop-handle-/)).toHaveLength(8);
  expect(screen.getByTestId("crop-handle-se")).toHaveStyle({
    width: "40px", height: "40px", transform: "translate(-20px, -20px)",
  });
  await userEvent.click(screen.getByText("正方形（1:1）"));
  expect(screen.queryByText("前台會以底色補滿空白處")).toBeNull();
});

it("滾輪、鍵盤及自由比例共用同一份裁切狀態", async () => {
  render(<ImageCropperModal {...props} defaultRatio="free" frame="auto" />);
  await loadCrop();
  expect(screen.getByTestId("crop-output-size")).toHaveTextContent("1600×1200");
  fireEvent.wheel(screen.getByTestId("crop-stage"), { deltaY: -1, clientX: 200, clientY: 150 });
  await screen.findByText("1.10x");
  fireEvent.keyDown(screen.getByTestId("crop-selection"), { key: "-" });
  await screen.findByText("1.00x");
  fireEvent.keyDown(screen.getByTestId("crop-selection"), { key: "ArrowLeft", altKey: true });
  await screen.findByText("輸出尺寸 1596×1200");
  await userEvent.click(screen.getByText("自由"));
  expect(screen.getByTestId("crop-output-size")).toHaveTextContent("1596×1200");
});

it("分享圖片改選正方形時提示輸出寬度不足，仍可上傳", async () => {
  render(<ImageCropperModal {...props} purpose="sharing" />);
  await loadCrop();
  await userEvent.click(screen.getByText("正方形（1:1）"));
  expect(screen.getByText(/目前尺寸 1080×1080.*建議尺寸 1200×630/)).toBeVisible();
  expect(screen.getByText("套用並上傳")).toBeEnabled();
});
