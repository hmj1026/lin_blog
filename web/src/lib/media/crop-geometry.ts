export const cropRatios = [
  { id: "square", label: "正方形（1:1）", aspect: 1, width: 1080, height: 1080 },
  { id: "banner", label: "頁首橫幅（1600×920）", aspect: 1600 / 920, width: 1600, height: 920 },
  { id: "standard", label: "4:3", aspect: 4 / 3, width: 1200, height: 900 },
  { id: "wide", label: "16:9", aspect: 16 / 9, width: 1280, height: 720 },
  { id: "landscape", label: "橫式（1200×630）", aspect: 1200 / 630, width: 1200, height: 630 },
  { id: "portrait", label: "4:5", aspect: 4 / 5, width: 1080, height: 1350 },
  { id: "original", label: "原始比例", aspect: undefined, width: 1920, height: 1920 },
  { id: "free", label: "自由", aspect: undefined, width: 1920, height: 1920 },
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

/** 以原圖像素指定裁切框寬或高；固定比例時另一邊跟著改變，超出畫面時縮到可容納的大小。 */
export function resizedCrop(crop: Rect, viewport: Size, natural: Size, zoom: number, change: Partial<Size>, aspect?: number): Rect {
  const wanted = {
    width: change.width === undefined ? undefined : change.width * viewport.width * zoom / natural.width,
    height: change.height === undefined ? undefined : change.height * viewport.height * zoom / natural.height,
  };
  const free = {
    width: Math.min(wanted.width ?? crop.width, viewport.width),
    height: Math.min(wanted.height ?? crop.height, viewport.height),
  };
  const lockedWidth = aspect && Math.min(wanted.width ?? free.height * aspect, viewport.width, viewport.height * aspect);
  const { width, height } = lockedWidth ? { width: lockedWidth, height: lockedWidth / aspect } : free;
  return { x: Math.min(crop.x, viewport.width - width), y: Math.min(crop.y, viewport.height - height), width, height };
}

export function outputSize(source: Size, ratio: CropRatio): Size {
  const scale = Math.min(1, ratio.width / source.width, ratio.height / source.height);
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(ratio.aspect ? width / ratio.aspect : source.height * scale));
  return { width, height };
}
