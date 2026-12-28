import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ImageCropperModal } from "@/components/admin/image-cropper-modal";

// Mock react-easy-crop
// It renders a container with images. It calls onCropComplete on mount or change.
vi.mock("react-easy-crop", () => ({
  // 沒有傳入 aspect 時，套件預設使用 4:3
  default: ({ onCropComplete, onZoomChange, aspect = 4 / 3 }: any) => {
    // Simulate initial crop complete
    setTimeout(() => {
        onCropComplete({ x: 0, y: 0, width: 100, height: 100 }, { x: 0, y: 0, width: 100, height: 100 });
    }, 0);
    return (
      <div data-testid="cropper" data-aspect={aspect}>
        <button onClick={() => onZoomChange(2)}>Zoom In Mock</button>
      </div>
    );
  },
}));

describe("ImageCropperModal", () => {
  const onCancel = vi.fn();
  const onConfirm = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not render when not open", () => {
    render(
      <ImageCropperModal
        open={false}
        imageUrl="test.jpg"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );
    expect(screen.queryByText("裁切封面")).not.toBeInTheDocument();
  });

  it("renders when open", async () => {
    render(
      <ImageCropperModal
        open={true}
        imageUrl="test.jpg"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );
    expect(screen.getByText("裁切封面")).toBeInTheDocument();
    expect(screen.getByTestId("cropper")).toBeInTheDocument();
  });

  it("handles cancel", async () => {
    render(
      <ImageCropperModal
        open={true}
        imageUrl="test.jpg"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );
    const cancelBtn = screen.getByText("取消");
    await userEvent.click(cancelBtn);
    expect(onCancel).toHaveBeenCalled();
  });

  it("handles confirm", async () => {
    render(
      <ImageCropperModal
        open={true}
        imageUrl="test.jpg"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );

    // Wait for initial onCropComplete
    // The "套用並上傳" button is disabled until area is set
    const confirmBtn = screen.getByText("套用並上傳");
    // Initially disabled?
    // In useEffect? No, area state set by callback.
    // Our mock calls it via setTimeout 0.
    
    await waitFor(() => {
        expect(confirmBtn).not.toBeDisabled();
    });

    await userEvent.click(confirmBtn);

    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({
      cropAreaPixels: expect.anything(),
      outputWidth: 1200, // Default preset w
    }));
  });

  it.each(["封面 1040×1040（1:1）", "橫式 1200×630", "16:9", "自由"])("「%s」的輸出比例與裁切框一致，圖片不會變形", async (label) => {
    render(<ImageCropperModal open imageUrl="test.jpg" onCancel={onCancel} onConfirm={onConfirm} />);

    await userEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(screen.getByText("套用並上傳")).toBeEnabled());
    await userEvent.click(screen.getByText("套用並上傳"));

    const { outputWidth, outputHeight } = onConfirm.mock.calls[0][0];
    expect(outputWidth / outputHeight).toBeCloseTo(Number(screen.getByTestId("cropper").dataset.aspect), 2);
  });

  it("不能縮到小於裁切框，否則存檔的範圍會與畫面不同", () => {
    render(<ImageCropperModal open imageUrl="test.jpg" onCancel={onCancel} onConfirm={onConfirm} />);

    fireEvent.change(screen.getByRole("slider"), { target: { value: "2" } });
    expect(screen.getByText("2.00x")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("slider"), { target: { value: "0.5" } });
    expect(screen.getByText("1.00x")).toBeInTheDocument();
  });

  it("changes aspect ratio preset", async () => {
    render(
      <ImageCropperModal
        open={true}
        imageUrl="test.jpg"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );

    const squarePreset = screen.getByText("封面 1040×1040（1:1）");
    await userEvent.click(squarePreset);

    // Click confirm to verify output width/height changed
    await waitFor(() => expect(screen.getByText("套用並上傳")).toBeEnabled());
    await userEvent.click(screen.getByText("套用並上傳"));

    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({
       outputWidth: 1040,
       outputHeight: 1040
    }));
  });
});
