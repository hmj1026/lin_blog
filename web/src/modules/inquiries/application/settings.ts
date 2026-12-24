import { z } from "zod";
import { email } from "@/lib/validations/fields";
import { INQUIRY_LIMITS } from "../domain/inquiry";
import type { InquirySettingsRepository } from "./ports";

const settingsSchema = z.object({
  showContactForm: z.boolean().optional(),
  contactSuccessMessage: z.string().trim().max(INQUIRY_LIMITS.successMessage, `送出成功訊息不可超過 ${INQUIRY_LIMITS.successMessage} 字`)
    .transform((value) => value || null).optional(),
  inquiryNotifyEnabled: z.boolean().optional(),
  inquiryNotifyEmail: z.union([z.literal("").transform(() => null), email], { error: "通知信箱格式不正確" }).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "請提供要修改的設定");

export function createInquirySettings(deps: { settings: InquirySettingsRepository }) {
  return {
    get: () => deps.settings.get(),
    /** 嚴格 partial 更新；聯絡頁開關、標題與說明仍走站點設定。 */
    update: async (input: unknown) => deps.settings.update(settingsSchema.parse(input)),
  };
}
