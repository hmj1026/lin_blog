import { email, error, flag, text, url } from "@/lib/validations/fields";
import { z } from "zod";

import { isSiteImage } from "@/lib/frontend/site-identity";
import { NEWSLETTER_COPY_LIMITS } from "@/modules/newsletter/application/section-copy";
import { ABOUT_INTRO_LIMITS, ABOUT_SEO_LIMITS } from "@/modules/site-settings/domain/constants";

/** 只驗證這次送出的值，改版前存下的超長文案不影響其他欄位。 */
const newsletterCopy = (field: keyof typeof NEWSLETTER_COPY_LIMITS) =>
  text.max(NEWSLETTER_COPY_LIMITS[field], `訂閱區塊文案最多 ${NEWSLETTER_COPY_LIMITS[field]} 字`).nullish();

const socialUrl = z.union([url.nullish(), z.literal("")], { error: "Invalid input" });
const optionalText = text.trim().transform((value) => value || null).nullish();
const optionalImage = optionalText.refine((value) => !value || isSiteImage(value), "請使用站內或指定 CDN 的圖片");

export const siteSettingSchema = z.object({
  // 欄位皆可省略，讓表單只送出實際變動的欄位，避免覆寫其他管理員剛改過的值。
  // 頁面開關（PAGE_SWITCH_KEYS）不在這裡：隨首頁草稿發布。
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
  newsletterTitle: newsletterCopy("newsletterTitle"),
  newsletterDesc: newsletterCopy("newsletterDesc"),
  newsletterConfirmHint: newsletterCopy("newsletterConfirmHint"),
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
}, { error });

export type SiteSettingInput = z.infer<typeof siteSettingSchema>;

/** 未帶欄位時不補值，舊草稿與舊版本才不會改掉目前內容。 */
const aboutSeoText = (label: string, field: keyof typeof ABOUT_SEO_LIMITS) => {
  const max = ABOUT_SEO_LIMITS[field];
  return text.trim()
    .max(max, `${label}最多 ${max} 字`)
    .refine((value) => !/\p{Cc}/u.test(value), `${label}不可包含換行或其他控制字元`)
    .transform((value) => value || null)
    .nullish();
};

const aboutIntroText = (label: string, field: keyof typeof ABOUT_INTRO_LIMITS) => {
  const max = ABOUT_INTRO_LIMITS[field];
  return text.trim().max(max, `${label}最多 ${max} 字`).transform((value) => value || null).nullish();
};

export const aboutContentSchema = z.object({
  aboutTitle: text.nullish(),
  aboutContent: text.nullish(),
  aboutAllowRawHtml: flag,
  aboutShowRawHtmlToc: flag,
  aboutSeoTitle: aboutSeoText("SEO 標題", "aboutSeoTitle"),
  aboutSeoDescription: aboutSeoText("SEO 說明", "aboutSeoDescription"),
  aboutHideTitle: flag.optional(),
  aboutExcerpt: aboutIntroText("摘要", "aboutExcerpt"),
  aboutPortrait: optionalImage,
  aboutPortraitAlt: aboutIntroText("人物圖片替代文字", "aboutPortraitAlt"),
}, { error }).refine(
  // 只帶一欄時另一欄沿用公開值，可能湊成沒有替代文字的圖片
  ({ aboutPortrait, aboutPortraitAlt }) => (aboutPortrait === undefined) === (aboutPortraitAlt === undefined),
  "人物圖片與替代文字須一起提供",
);

export type AboutContentInput = z.infer<typeof aboutContentSchema>;
