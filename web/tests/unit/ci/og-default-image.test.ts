import path from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";

// post-metadata.ts 在文章沒有封面與分享圖時使用 /og-default.jpg
it("預設分享圖存在，且為社群平台建議的 1200×630 JPEG", async () => {
  const { format, width, height } = await sharp(path.resolve("public/og-default.jpg")).metadata();
  expect({ format, width, height }).toEqual({ format: "jpeg", width: 1200, height: 630 });
});
