import { z } from "zod";
import { ALT_TEXT_MAX_LENGTH, CAPTION_MAX_LENGTH } from "@/modules/media/presentation/media-filters";
import { error, text } from "./fields";

const limited = (label: string, max: number) => text.trim().max(max, `${label}最多 ${max} 字`).nullable().optional();

/** 媒體資訊更新；只改有帶的欄位，空字串代表清空。 */
export const mediaMetadataSchema = z.object({
  altText: limited("替代文字", ALT_TEXT_MAX_LENGTH),
  caption: limited("圖片說明", CAPTION_MAX_LENGTH),
}, { error }).refine((value) => value.altText !== undefined || value.caption !== undefined, "請提供要更新的欄位");
