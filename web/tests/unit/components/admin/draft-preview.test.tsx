import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DraftPreview } from "@/components/admin/draft-preview";

it("首次載入跨來源錯誤頁時立即提示", async () => {
  render(<DraftPreview page="homepage" version={0} />);
  const frame = screen.getByTitle("草稿預覽");
  Object.defineProperty(frame, "contentWindow", {
    value: { get location() { throw new DOMException("無法讀取", "SecurityError"); } },
  });
  fireEvent.load(frame);
  expect(await screen.findByRole("button", { name: "重新載入預覽" })).toBeVisible();
});

it("更新後回到原捲動位置，離開預覽網址後不重新整理", () => {
  const { rerender } = render(<DraftPreview page="homepage" version={0} />);
  const frame = screen.getByTitle("草稿預覽") as HTMLIFrameElement;
  const location = { href: frame.src, reload: vi.fn() };
  const scrollTo = vi.fn();
  Object.defineProperty(frame, "contentWindow", { value: { location, scrollY: 320, scrollTo } });
  rerender(<DraftPreview page="homepage" version={1} />);
  fireEvent.load(frame);
  expect(scrollTo).toHaveBeenCalledWith(0, 320);
  location.href = "about:blank";
  rerender(<DraftPreview page="homepage" version={2} />);
  expect(location.reload).toHaveBeenCalledTimes(1);
});

it("首次載入完成時不把已捲到的位置蓋回頂端", () => {
  // 預覽可能在 load 之前就可操作，使用者已經按過「看位置」
  render(<DraftPreview page="homepage" version={0} />);
  const frame = screen.getByTitle("草稿預覽") as HTMLIFrameElement;
  const scrollTo = vi.fn();
  Object.defineProperty(frame, "contentWindow", { value: { location: { href: frame.src, reload: vi.fn() }, scrollY: 320, scrollTo } });
  fireEvent.load(frame);
  expect(scrollTo).not.toHaveBeenCalled();
});

it("草稿改選版型後，預覽從頂端開始", () => {
  const layouts = [{ key: "EDITORIAL", label: "編輯風" }, { key: "NOTEBOOK", label: "筆記風" }];
  const { rerender } = render(<DraftPreview page="homepage" version={0} layouts={layouts} />);
  const frame = screen.getByTitle("草稿預覽") as HTMLIFrameElement;
  const location = { href: frame.src, reload: vi.fn() };
  const scrollTo = vi.fn();
  Object.defineProperty(frame, "contentWindow", { value: { location, scrollY: 320, scrollTo } });
  rerender(<DraftPreview page="homepage" version={1} layouts={layouts} />);
  fireEvent.load(frame);
  expect(scrollTo).toHaveBeenLastCalledWith(0, 320);

  rerender(<DraftPreview page="homepage" version={1} layouts={[...layouts].reverse()} />);
  location.href = frame.src;
  fireEvent.load(frame);
  expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
});

it("讀取預覽時的其他例外仍會拋出", () => {
  const { rerender } = render(<DraftPreview page="homepage" version={0} />);
  Object.defineProperty(screen.getByTitle("草稿預覽"), "contentWindow", {
    value: { get location() { throw new DOMException("非跨來源錯誤", "InvalidStateError"); } },
  });
  expect(() => rerender(<DraftPreview page="homepage" version={1} />)).toThrow("非跨來源錯誤");
});

it("預覽無法讀取時仍可更新草稿，重新載入成功後移除提示", async () => {
  const { rerender } = render(<DraftPreview page="homepage" version={0} />);
  const frame = screen.getByTitle("草稿預覽") as HTMLIFrameElement;
  Object.defineProperty(frame, "contentWindow", {
    value: { get location() { throw new DOMException("無法讀取", "SecurityError"); } },
  });
  rerender(<DraftPreview page="homepage" version={1} />);
  expect(await screen.findByText("預覽載入失敗，仍可繼續編輯。")).toBeVisible();
  rerender(<DraftPreview page="homepage" version={2} />);
  fireEvent.click(screen.getByRole("button", { name: "重新載入預覽" }));
  const next = screen.getByTitle("草稿預覽") as HTMLIFrameElement;
  expect(next).not.toBe(frame);
  const scrollTo = vi.fn();
  Object.defineProperty(next, "contentWindow", { value: { location: { href: next.src }, scrollTo } });
  fireEvent.load(next);
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
  expect(screen.queryByText(/預覽載入失敗/)).toBeNull();
});
