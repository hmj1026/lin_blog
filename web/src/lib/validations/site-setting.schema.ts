import { email, error, flag, text, url } from "@/lib/validations/fields";
import { z } from "zod";

import { isSiteImage } from "@/lib/frontend/site-identity";

const socialUrl = z.union([url.nullish(), z.literal("")], { error: "Invalid input" });
const optionalText = text.trim().transform((value) => value || null).nullish();
const optionalImage = optionalText.refine((value) => !value || isSiteImage(value), "請使用站內或指定 CDN 的圖片");

export const siteSettingSchema = z.object({
  // optional 讓表單可送出真正的 partial payload：僅傳送實際變動的欄位，
  // 避免分區儲存時無條件覆寫其他管理員剛改過的 showBlogLink。
  showBlogLink: flag.optional(),
  // 站點基本資訊
  siteName: text.nullish(),
  authorName: optionalText,
  authorTitle: optionalText,
  authorAvatar: optionalImage,
  brandLogo: optionalImage,
  siteTagline: text.nullish(),
  siteDescription: text.nullish(),
  contactEmail: email.nullish(),
  copyrightText: text.nullish(),
  // Hero 區塊
  heroBadge: text.nullish(),
  heroTitle: text.nullish(),
  heroSubtitle: text.nullish(),
  heroImage: text.nullish(),
  // 統計數據
  statsArticles: text.nullish(),
  statsSubscribers: text.nullish(),
  statsRating: text.nullish(),
  // Featured 區塊
  featuredTitle: text.nullish(),
  featuredDesc: text.nullish(),
  // Categories 區塊
  categoriesTitle: text.nullish(),
  categoriesDesc: text.nullish(),
  // Latest 區塊
  latestTitle: text.nullish(),
  latestDesc: text.nullish(),
  // Community 區塊
  communityTitle: text.nullish(),
  communityDesc: text.nullish(),
  // Newsletter
  showNewsletter: flag.optional(),
  newsletterTitle: text.nullish(),
  newsletterDesc: text.nullish(),
  newsletterConfirmHint: text.nullish(),
  // Contact
  showContact: flag.optional(),
  contactTitle: text.nullish(),
  contactDesc: text.nullish(),
  // Social Platforms
  showFacebook: flag.optional(),
  facebookUrl: socialUrl,
  showInstagram: flag.optional(),
  instagramUrl: socialUrl,
  showThreads: flag.optional(),
  threadsUrl: socialUrl,
  showLine: flag.optional(),
  lineUrl: socialUrl,
  showAbout: flag.optional(),
}, { error });

export type SiteSettingInput = z.infer<typeof siteSettingSchema>;

export const aboutContentSchema = z.object({
  aboutTitle: text.nullish(),
  aboutContent: text.nullish(),
  aboutAllowRawHtml: flag,
  aboutShowRawHtmlToc: flag,
}, { error });

export type AboutContentInput = z.infer<typeof aboutContentSchema>;
