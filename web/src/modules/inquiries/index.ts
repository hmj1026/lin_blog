/** 合作聯絡模組 DI 組合根。 */
import "server-only";

import { logger } from "@/lib/logger";
import { sitePagesUseCases } from "@/modules/site-pages";
import { createInquiryHandling } from "./application/handling";
import { createInquiryNotification } from "./application/notification";
import { createInquirySettings } from "./application/settings";
import { createInquirySubmission } from "./application/submission";
import { createInquiryTypeManagement } from "./application/types";
import { contactCaptchaVerifier, contactNotificationTransport, contactRateLimiter, isContactCaptchaConfigured } from "./infrastructure/config";
import { inquiryRepositoryPrisma } from "./infrastructure/prisma/inquiry.repository.prisma";
import { inquirySettingsRepositoryPrisma } from "./infrastructure/prisma/inquiry-settings.repository.prisma";
import { inquiryTypeRepositoryPrisma } from "./infrastructure/prisma/inquiry-type.repository.prisma";

const now = () => new Date();

export const inquirySubmission = createInquirySubmission({
  inquiries: inquiryRepositoryPrisma,
  types: inquiryTypeRepositoryPrisma,
  services: { listOpen: () => sitePagesUseCases.listOpenServices() },
  settings: inquirySettingsRepositoryPrisma,
  captcha: contactCaptchaVerifier,
  captchaConfigured: isContactCaptchaConfigured,
  rateLimiter: contactRateLimiter,
  now,
});
export const inquiryHandling = createInquiryHandling({ inquiries: inquiryRepositoryPrisma, now });
export const inquiryTypes = createInquiryTypeManagement({ types: inquiryTypeRepositoryPrisma, now });
export const inquirySettings = createInquirySettings({ settings: inquirySettingsRepositoryPrisma });
export const inquiryNotification = createInquiryNotification({
  inquiries: inquiryRepositoryPrisma,
  settings: inquirySettingsRepositoryPrisma,
  transport: contactNotificationTransport,
  now,
  warn: (event, context) => logger.warn(event, context),
});

export { toInquiryFilter, type InquiryListFilter, type InquiryListItem } from "./application/handling";
export type { NotificationInactiveReason } from "./application/notification";
export type { FormUnavailableReason } from "./application/submission";
export type { InquiryRecord, InquirySettings, InquiryTypeRecord } from "./application/ports";
