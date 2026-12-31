import type { CropRatioId, Size } from "./crop-geometry";

const square = { warnIfSmall: true, width: 1080, height: 1080, defaultRatio: "square", frame: "square" } as const;
const landscape = { warnIfSmall: true, width: 1200, height: 630, defaultRatio: "landscape", frame: "auto" } as const;

export const imagePurposes = {
  cover: { ...square, name: "封面" },
  caseCover: { warnIfSmall: true, width: 1600, height: 900, name: "案例封面", defaultRatio: "wide", frame: "auto" },
  homepage: { ...square, name: "首頁區塊圖片" },
  hero: { ...landscape, name: "Hero 圖片" },
  authorAvatar: { ...square, name: "作者頭像", frame: "circle" },
  brandLogo: { ...square, name: "品牌標誌", frame: "circle" },
  sharing: { ...landscape, name: "分享圖片" },
  placementHeader: { warnIfSmall: true, width: 1600, height: 920, name: "版面頁首圖片", defaultRatio: "banner", frame: "auto" },
  placementCard: { warnIfSmall: true, width: 1200, height: 900, name: "版面圖片", defaultRatio: "standard", frame: "auto" },
  content: { ...square, warnIfSmall: false, name: "內文圖片", defaultRatio: "original", frame: "auto" },
} as const satisfies Record<string, Size & {
  warnIfSmall: boolean;
  name: string;
  defaultRatio: CropRatioId;
  frame: "square" | "circle" | "auto";
}>;

export type ImagePurpose = keyof typeof imagePurposes;

export function cropSettings(purpose: ImagePurpose) {
  const { defaultRatio, frame } = imagePurposes[purpose];
  return { purpose, defaultRatio, frame };
}

export function recommendedSize(purpose: ImagePurpose) {
  const { width, height } = imagePurposes[purpose];
  return `建議尺寸 ${width}×${height}`;
}

export function sizeWarning(purpose: ImagePurpose, { width, height }: Size) {
  const target = imagePurposes[purpose];
  if (!target.warnIfSmall) return "";
  if (width >= target.width && height >= target.height) return "";
  return `目前尺寸 ${width}×${height}，小於${recommendedSize(purpose)}，仍可使用。`;
}
