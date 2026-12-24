import { prisma } from "@/lib/db";
import type { InquirySettings, InquirySettingsRepository } from "../../application/ports";

/** 與站點設定同一筆資料；這裡的欄位不進公開的站點設定回應。 */
const KEY = "default";
const select = {
  showContact: true, showContactForm: true, contactSuccessMessage: true,
  inquiryNotifyEnabled: true, inquiryNotifyEmail: true,
} as const;

const defaults: InquirySettings = {
  showContact: false, showContactForm: false, contactSuccessMessage: null,
  inquiryNotifyEnabled: false, inquiryNotifyEmail: null,
};

export const inquirySettingsRepositoryPrisma: InquirySettingsRepository = {
  async get() {
    return (await prisma.siteSetting.findUnique({ where: { key: KEY }, select })) ?? defaults;
  },

  update(data) {
    return prisma.siteSetting.upsert({ where: { key: KEY }, create: { key: KEY, ...data }, update: data, select });
  },
};
