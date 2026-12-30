import { expect, it } from "vitest";
import { centeredCrop, cropRatios, outputSize, sourceRect } from "@/lib/media/crop-geometry";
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

it("原始比例保留原尺寸，自由比例限制長邊，固定比例不放大小圖", () => {
  const [original, free, square, landscape, wide] = cropRatios;
  expect(outputSize(natural, original)).toEqual(natural);
  expect(outputSize({ width: 1500, height: 3000 }, free)).toEqual({ width: 960, height: 1920 });
  expect(outputSize({ width: 43.51, height: 43.49 }, square)).toEqual({ width: 44, height: 44 });
  expect(outputSize({ width: 300, height: 157.5 }, landscape)).toEqual({ width: 300, height: 158 });
  expect(outputSize(natural, wide)).toEqual({ width: 1280, height: 720 });
  expect(outputSize({ width: 0.2, height: 0.2 }, free)).toEqual({ width: 1, height: 1 });
});
