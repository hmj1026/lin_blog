import { defaultNewsletterBudgets, newsletterBudgetSchema, newsletterBudgetsSchema } from "@/modules/newsletter/application/delivery-settings";
import { z } from "zod";
import { NEWSLETTER_COPY_LIMITS } from "@/modules/newsletter/application/section-copy";
import { DEFAULT_DEFERRED_RETENTION_DAYS, deferredRetentionDaysSchema } from "@/modules/newsletter/application/retention-policy";
import { siteSettingSchema, aboutContentSchema } from "@/lib/validations/site-setting.schema";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { DEFAULT_SITE_SETTING_KEY } from "../domain";
import type { RevisionContext } from "@/modules/revisions";
import { assertPortraitAlt } from "./about-draft";
import type { SiteSettingRecord, SiteSettingsRepository } from "./ports";

/** 訂閱區塊文案：清空代表回到前台預設文字。 */
const sectionCopy = (maxLength: number) => z.string().trim().max(maxLength).transform((value) => value || null).nullable().optional();

/** Newsletter 專用 partial 設定，不讓一般設定入口寫入寄信開關。 */
const newsletterSettingsSchema = z.object({
  newsletterTitle: sectionCopy(NEWSLETTER_COPY_LIMITS.newsletterTitle),
  newsletterDesc: sectionCopy(NEWSLETTER_COPY_LIMITS.newsletterDesc),
  newsletterConfirmHint: sectionCopy(NEWSLETTER_COPY_LIMITS.newsletterConfirmHint),
  showNewsletter: z.boolean().optional(),
  newsletterEmailEnabled: z.boolean().optional(),
  newsletterRetentionDays: deferredRetentionDaysSchema.optional(),
  newsletterDailyLimit: newsletterBudgetSchema.optional(),
  newsletterMonthlyLimit: newsletterBudgetSchema.optional(),
  newsletterBackfillDailyLimit: newsletterBudgetSchema.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "請提供要修改的設定");

export type SiteSettingsUseCases = ReturnType<typeof createSiteSettingsUseCases>;

/**
 * 站點設定預設值
 */
const defaultRecord: SiteSettingRecord = {
  ...defaultNewsletterBudgets,
  showBlogLink: true,
  showCases: true,
  showSearchEntry: true,
  showFooterSocial: true,
  showFooterNewsletter: true,
  siteName: null,
  authorName: null,
  authorTitle: null,
  authorAvatar: null,
  brandLogo: null,
  siteTagline: null,
  siteDescription: null,
  contactEmail: null,
  copyrightText: null,
  heroBadge: null,
  heroTitle: null,
  heroSubtitle: null,
  heroImage: null,
  statsArticles: null,
  statsSubscribers: null,
  statsRating: null,
  featuredTitle: null,
  featuredDesc: null,
  categoriesTitle: null,
  categoriesDesc: null,
  latestTitle: null,
  latestDesc: null,
  communityTitle: null,
  communityDesc: null,
  showNewsletter: false,
  newsletterEmailEnabled: false,
  newsletterRetentionDays: DEFAULT_DEFERRED_RETENTION_DAYS,
  newsletterTitle: null,
  newsletterDesc: null,
  newsletterConfirmHint: null,
  showContact: false,
  contactTitle: null,
  contactDesc: null,
  // Social Platforms
  showFacebook: false,
  facebookUrl: null,
  showInstagram: false,
  instagramUrl: null,
  showThreads: false,
  threadsUrl: null,
  showLine: false,
  lineUrl: null,
  showAbout: false,
  aboutTitle: null,
  aboutContent: null,
  aboutAllowRawHtml: false,
  aboutShowRawHtmlToc: false,
  aboutSeoTitle: null,
  aboutSeoDescription: null,
  aboutHideTitle: false,
  aboutExcerpt: null,
  aboutPortrait: null,
  aboutPortraitAlt: null,
};

/** Newsletter 設定讀寫共用的白名單投影。 */
function toNewsletterSettings(record: SiteSettingRecord) {
  return {
    showNewsletter: record.showNewsletter,
    newsletterEmailEnabled: record.newsletterEmailEnabled,
    newsletterRetentionDays: record.newsletterRetentionDays,
    newsletterDailyLimit: record.newsletterDailyLimit,
    newsletterMonthlyLimit: record.newsletterMonthlyLimit,
    newsletterBackfillDailyLimit: record.newsletterBackfillDailyLimit,
    newsletterTitle: record.newsletterTitle,
    newsletterDesc: record.newsletterDesc,
    newsletterConfirmHint: record.newsletterConfirmHint,
  };
}

export function createSiteSettingsUseCases(deps: { repo: SiteSettingsRepository }) {
  return {
    /** 取得預設站點設定；同一請求內的去重由 `siteSettingsQueries.getDefault` 負責。 */
    getDefault: (): Promise<SiteSettingRecord | null> => deps.repo.getByKey(DEFAULT_SITE_SETTING_KEY),

    /** 每次讀取最新開關，dispatch 不沿用 render/request cache。 */
    async getNewsletterSettings() {
      const settings = await deps.repo.getByKey(DEFAULT_SITE_SETTING_KEY);
      return toNewsletterSettings({ ...defaultRecord, ...settings });
    },

    /** 只更新 Newsletter 白名單欄位，公開及後台共用同一持久化來源。 */
    async updateNewsletterSettings(payload: unknown, revision: RevisionContext = { actorId: null }) {
      const data = newsletterSettingsSchema.parse(payload);
      const current = await deps.repo.getByKey(DEFAULT_SITE_SETTING_KEY);
      newsletterBudgetsSchema.parse({ ...defaultNewsletterBudgets, ...current, ...data });
      const settings = await deps.repo.upsert({
        key: DEFAULT_SITE_SETTING_KEY,
        create: { ...defaultRecord, ...current, ...data }, update: data,
        revision: { ...revision, resource: "site-settings" },
      });
      return toNewsletterSettings(settings);
    },

    /**
     * 取得預設站點設定，若不存在則建立
     */
    async getOrCreateDefault(): Promise<SiteSettingRecord> {
      const existing = await deps.repo.getByKey(DEFAULT_SITE_SETTING_KEY);
      if (existing) return existing;
      const created = await deps.repo.create({ key: DEFAULT_SITE_SETTING_KEY });
      return created;
    },

    /**
     * 更新預設站點設定
     */
    async updateDefault(payload: z.infer<typeof siteSettingSchema>, revision: RevisionContext = { actorId: null }): Promise<SiteSettingRecord> {
      const data = siteSettingSchema.parse(payload);
      const updated = await deps.repo.upsert({
        key: DEFAULT_SITE_SETTING_KEY,
        create: { ...defaultRecord, ...data },
        update: data,
        revision: { ...revision, resource: "site-settings" },
      });
      return updated;
    },

    /**
     * 更新 About 內容（僅寫入「關於我」欄位，與主設定表單分離避免互相覆寫；未帶的 SEO 與標題區欄位保留目前值）。
     * 依 aboutAllowRawHtml 用對應 sanitizer 做 server 端淨化。
     */
    async updateAboutContent(payload: unknown, revision: RevisionContext = { actorId: null }): Promise<SiteSettingRecord> {
      const { aboutTitle, aboutContent, aboutAllowRawHtml, aboutShowRawHtmlToc, ...optional } = aboutContentSchema.parse(payload);
      assertPortraitAlt(optional);
      const sanitizedContent =
        aboutContent == null ? null : sanitizeContentByMode(aboutContent, aboutAllowRawHtml);
      const contentFields = {
        aboutTitle: aboutTitle ?? null,
        aboutContent: sanitizedContent,
        aboutAllowRawHtml,
        aboutShowRawHtmlToc,
        ...optional,
      };
      const updated = await deps.repo.upsert({
        key: DEFAULT_SITE_SETTING_KEY,
        create: { ...defaultRecord, ...contentFields },
        update: contentFields,
        revision: { ...revision, resource: "about" },
      });
      return updated;
    },
  };
}
