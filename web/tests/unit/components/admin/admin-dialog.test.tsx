import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AdminDialog } from "@/components/admin/admin-dialog";

it("由外層控制取消與關閉，卸載時離開模態", async () => {
  const onClose = vi.fn();
  const props = { title: "測試", children: "說明", onClose };
  const view = render(<AdminDialog {...props} open dismissible={false} />);
  const dialog = screen.getByRole("dialog", { name: "測試" });
  expect(dialog.tagName).toBe("DIALOG");
  await userEvent.keyboard("{Escape}");
  expect(onClose).not.toHaveBeenCalled();
  view.rerender(<AdminDialog {...props} open />);
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
  expect(dialog).toHaveAttribute("open");
  view.unmount();
  expect(dialog).not.toHaveAttribute("open");
});

it("裁切上傳期間不能取消或用 Escape 離開", async () => {
  const { ImageCropperModal } = await import("@/components/admin/image-cropper-modal");
  const cancel = vi.fn();
  let finish!: () => void;
  const uploading = new Promise<void>(resolve => { finish = resolve; });
  render(<ImageCropperModal open imageUrl="test.jpg" onCancel={cancel} onConfirm={() => uploading} />);
  await userEvent.click(screen.getByRole("button", { name: "套用並上傳" }));
  expect(screen.getByRole("button", { name: "取消" })).toBeDisabled();
  await userEvent.keyboard("{Escape}");
  expect(cancel).not.toHaveBeenCalled();
  finish();
  expect(await screen.findByRole("button", { name: "套用並上傳" })).toBeEnabled();
});

vi.mock("react-easy-crop", async () => {
  const { useEffect, useState } = await import("react");
  function Cropper({ onCropComplete }: { onCropComplete: (a: unknown, b: object) => void }) {
    const [complete] = useState(() => onCropComplete);
    useEffect(() => complete({}, { width: 100, height: 100, x: 0, y: 0 }), [complete]);
    return null;
  }
  return { default: Cropper };
});
