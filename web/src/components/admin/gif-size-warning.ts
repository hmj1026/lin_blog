import { imagePurposes, sizeWarning, type ImagePurpose } from "@/lib/media/image-purposes";
import { getImageDimensions } from "./post-form/utils";

export async function gifSizeWarning(file: File, purpose: ImagePurpose) {
  if (!imagePurposes[purpose].warnIfSmall) return "";
  // GIF 不裁切，讀不到尺寸時仍可上傳原檔。
  const size = await getImageDimensions(file).catch(error => {
    console.warn("無法讀取 GIF 尺寸", error);
    return null;
  });
  return size ? sizeWarning(purpose, size) : "";
}
