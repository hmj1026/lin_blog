import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, vi } from "vitest";

export function mockCropBrowser() {
  let count = 0;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:" + ++count);
    static revokeObjectURL = vi.fn();
  });
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback, type) => callback(new Blob([], { type })));
  return drawImage;
}

export async function loadCrop() {
  const stage = await screen.findByTestId("crop-stage");
  vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 300));
  const image = stage.querySelector("img")!;
  Object.defineProperties(image, {
    complete: { value: true }, naturalWidth: { value: 1600 }, naturalHeight: { value: 1200 },
  });
  fireEvent.load(image);
  await waitFor(() => expect(screen.getByText("套用並上傳")).toBeEnabled());
}
