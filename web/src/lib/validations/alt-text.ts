import { ALT_TEXT_MAX_LENGTH } from "@/modules/media/presentation/media-filters";
import { text } from "./fields";

/** 單行的替代文字：限制長度並拒絕控制字元。媒體與封面共用。 */
export const altTextSchema = (label: string) => text.trim()
  .max(ALT_TEXT_MAX_LENGTH, `${label}最多 ${ALT_TEXT_MAX_LENGTH} 字`)
  .refine((value) => !/\p{Cc}/u.test(value), `${label}不可包含控制字元`);
