import { expect, it } from "vitest";
import { centeredCrop, cropRatios, outputSize, resizedCrop, sourceRect } from "@/lib/media/crop-geometry";
import { needsCrop } from "@/lib/media/upload-image";

const natural = { width: 1600, height: 900 };
const viewport = { width: 400, height: 225 };
const full = { ...viewport, x: 0, y: 0 };

it("只有 GIF 略過裁切", () => {
  expect(needsCrop(new File([], "a.gif", { type: "image/gif" }))).toBe(false);
  expect(needsCrop(new File([], "a.png", { type: "image/png" }))).toBe(true);
});

it("將縮放及位移反算成原圖範圍，排除越界部分", () => {
  expect(sourceRect(full, viewport, natural, 2, { x: 50, y: -25 }))
    .toEqual({ x: 300, y: 275, width: 800, height: 450 });
  expect(sourceRect({ x: -1, y: -1, width: 405, height: 230 }, viewport, natural, 1, { x: 0, y: 0 }))
    .toEqual({ ...natural, x: 0, y: 0 });
});

it("最大裁切框在橫圖與直圖都置中", () => {
  expect(centeredCrop(viewport, 1)).toEqual({ x: 87.5, y: 0, width: 225, height: 225 });
  expect(centeredCrop({ width: 200, height: 400 }, 2)).toEqual({ x: 0, y: 150, width: 200, height: 100 });
});

it("以原圖像素指定寬高，可得到 900×500 且不超出畫面", () => {
  const size = (crop: typeof full, zoom = 1) => {
    const { width, height } = sourceRect(crop, viewport, natural, zoom, { x: 0, y: 0 });
    return { width: Math.round(width), height: Math.round(height) };
  };
  const wide = resizedCrop(full, viewport, natural, 1, { width: 900 });
  const crop = resizedCrop(wide, viewport, natural, 1, { height: 500 });
  expect(size(crop)).toEqual({ width: 900, height: 500 });
  // 靠右下時往回移，不超出圖片
  expect(resizedCrop({ x: 300, y: 200, width: 50, height: 20 }, viewport, natural, 1, { width: 800, height: 450 }))
    .toEqual({ x: 200, y: 112.5, width: 200, height: 112.5 });
  expect(size(resizedCrop(full, viewport, natural, 1, { width: 99999 }))).toEqual(natural);
  // 放大後只能選到畫面內的範圍
  expect(size(resizedCrop(full, viewport, natural, 2, { width: 1200, height: 300 }), 2)).toEqual({ width: 800, height: 300 });
});

it("固定比例時，改一邊另一邊跟著變", () => {
  expect(resizedCrop(full, viewport, natural, 1, { width: 400 }, 1)).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  expect(resizedCrop(full, viewport, natural, 1, { height: 400 }, 2)).toEqual({ x: 0, y: 0, width: 200, height: 100 });
  expect(resizedCrop(full, viewport, natural, 1, { width: 1600 }, 1)).toEqual({ x: 0, y: 0, width: 225, height: 225 });
});

it("原始比例保留原尺寸，自由比例限制長邊，固定比例不放大小圖", () => {
  expect(cropRatios.map(item => item.label)).toEqual([
    "正方形（1:1）", "頁首橫幅（1600×920）", "4:3", "16:9", "橫式（1200×630）", "4:5", "原始比例", "自由",
  ]);
  const [square, , , wide, landscape, , original, free] = cropRatios;
  expect(outputSize(natural, original)).toEqual(natural);
  expect(outputSize({ width: 1500, height: 3000 }, free)).toEqual({ width: 960, height: 1920 });
  expect(outputSize({ width: 43.51, height: 43.49 }, square)).toEqual({ width: 44, height: 44 });
  expect(outputSize({ width: 300, height: 157.5 }, landscape)).toEqual({ width: 300, height: 158 });
  expect(outputSize(natural, wide)).toEqual({ width: 1280, height: 720 });
  expect(outputSize({ width: 0.2, height: 0.2 }, free)).toEqual({ width: 1, height: 1 });
});
