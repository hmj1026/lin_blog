import { z } from "zod";
import { CAPTION_MAX_LENGTH } from "@/modules/media/presentation/media-filters";
import { altTextSchema } from "./alt-text";
import { error, text } from "./fields";

/** Tab、CR、LF 以外的控制字元。 */
const CAPTION_CONTROLS = /[^\P{Cc}\t\r\n]/u;

const caption = text.trim().max(CAPTION_MAX_LENGTH, `圖片說明最多 ${CAPTION_MAX_LENGTH} 字`)
  .refine((value) => !CAPTION_CONTROLS.test(value), "圖片說明不可包含控制字元");

/** 媒體資訊更新；只改有帶的欄位，空字串代表清空。 */
export const mediaMetadataSchema = z.object({
  altText: altTextSchema("替代文字").nullable().optional(),
  caption: caption.nullable().optional(),
}, { error }).refine((value) => value.altText !== undefined || value.caption !== undefined, "請提供要更新的欄位");
