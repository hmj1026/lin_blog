export const cropRatios = [
  { id: "original", label: "原始比例", aspect: undefined, width: 1920, height: 1920 },
  { id: "free", label: "自由", aspect: undefined, width: 1920, height: 1920 },
  { id: "square", label: "正方形（1:1）", aspect: 1, width: 1040, height: 1040 },
  { id: "landscape", label: "橫式（1200×630）", aspect: 1200 / 630, width: 1200, height: 630 },
  { id: "wide", label: "16:9", aspect: 16 / 9, width: 1280, height: 720 },
] as const;

export type CropRatio = typeof cropRatios[number];
export type CropRatioId = CropRatio["id"];
export type Size = { width: number; height: number };
type Point = { x: number; y: number };
export type Rect = Point & Size;

export function centeredCrop(viewport: Size, aspect: number): Rect {
  const width = Math.min(viewport.width, viewport.height * aspect);
  const height = width / aspect;
  return { x: (viewport.width - width) / 2, y: (viewport.height - height) / 2, width, height };
}

export function sourceRect(crop: Rect, viewport: Size, natural: Size, zoom: number, offset: Point): Rect {
  function coordinate(value: number, pan: number, length: number, pixels: number) {
    const fraction = ((value - pan) / length - 0.5) / zoom + 0.5;
    return Math.min(1, Math.max(0, fraction)) * pixels;
  }
  const x = coordinate(crop.x, offset.x, viewport.width, natural.width);
  const y = coordinate(crop.y, offset.y, viewport.height, natural.height);
  const right = coordinate(crop.x + crop.width, offset.x, viewport.width, natural.width);
  const bottom = coordinate(crop.y + crop.height, offset.y, viewport.height, natural.height);
  return { x, y, width: right - x, height: bottom - y };
}

export function outputSize(source: Size, ratio: CropRatio): Size {
  const scale = Math.min(1, ratio.width / source.width, ratio.height / source.height);
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(ratio.aspect ? width / ratio.aspect : source.height * scale));
  return { width, height };
}
