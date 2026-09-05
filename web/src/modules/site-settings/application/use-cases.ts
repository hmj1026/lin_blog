import { defaultNewsletterBudgets, newsletterBudgetSchema, newsletterBudgetsSchema } from "@/modules/newsletter/application/delivery-settings";
import { z } from "zod";
import { DEFAULT_DEFERRED_RETENTION_DAYS, deferredRetentionDaysSchema } from "@/modules/newsletter/application/retention-policy";
import { siteSettingSchema, aboutContentSchema } from "@/lib/validations/site-setting.schema";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { DEFAULT_SITE_SETTING_KEY } from "../domain";
import type { SiteSettingRecord, SiteSettingsRepository } from "./ports";

// 安全的 cache 包裝，當 React.cache 不可用時（如測試環境）提供 fallback
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const safeCache = <T extends (...args: any[]) => any>(fn: T): T => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { cache } = require("react");
    if (typeof cache === "function") {
      return cache(fn);
    }
  } catch {
    // React.cache 不可用，返回原函數
  }
  return fn;
};

/** Newsletter 專用 partial 設定，不讓一般設定入口寫入寄信開關。 */
const newsletterSettingsSchema = z.object({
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
  siteName: null,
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
};

export function createSiteSettingsUseCases(deps: { repo: SiteSettingsRepository }) {
  /**
   * 取得預設站點設定（使用 React.cache 實現請求級去重）
   * 同一請求中多次調用只會執行一次實際查詢
   */
  const getDefault = safeCache(async (): Promise<SiteSettingRecord | null> => {
    const setting = await deps.repo.getByKey(DEFAULT_SITE_SETTING_KEY);
    if (!setting) return null;
    return setting;
  });

  return {
    getDefault,

    /** 每次讀取最新開關，dispatch 不沿用 render/request cache。 */
    async getNewsletterSettings() {
      const settings = await deps.repo.getByKey(DEFAULT_SITE_SETTING_KEY);
      return {
        showNewsletter: settings?.showNewsletter === true,
        newsletterEmailEnabled: settings?.newsletterEmailEnabled === true,
        newsletterRetentionDays: settings?.newsletterRetentionDays ?? DEFAULT_DEFERRED_RETENTION_DAYS,
        newsletterDailyLimit: settings?.newsletterDailyLimit ?? defaultNewsletterBudgets.newsletterDailyLimit,
        newsletterMonthlyLimit: settings?.newsletterMonthlyLimit ?? defaultNewsletterBudgets.newsletterMonthlyLimit,
        newsletterBackfillDailyLimit: settings?.newsletterBackfillDailyLimit ?? defaultNewsletterBudgets.newsletterBackfillDailyLimit,
      };
    },

    /** 只更新 Newsletter 白名單欄位，公開及後台共用同一持久化來源。 */
    async updateNewsletterSettings(payload: unknown) {
      const data = newsletterSettingsSchema.parse(payload);
      const current = await deps.repo.getByKey(DEFAULT_SITE_SETTING_KEY);
      newsletterBudgetsSchema.parse({ ...defaultNewsletterBudgets, ...current, ...data });
      const settings = await deps.repo.upsert({
        key: DEFAULT_SITE_SETTING_KEY,
        create: { ...defaultRecord, ...current, ...data }, update: data,
      });
      return {
        showNewsletter: settings.showNewsletter,
        newsletterEmailEnabled: settings.newsletterEmailEnabled,
        newsletterRetentionDays: settings.newsletterRetentionDays,
        newsletterDailyLimit: settings.newsletterDailyLimit,
        newsletterMonthlyLimit: settings.newsletterMonthlyLimit,
        newsletterBackfillDailyLimit: settings.newsletterBackfillDailyLimit,
      };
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
    async updateDefault(payload: z.infer<typeof siteSettingSchema>): Promise<SiteSettingRecord> {
      const data = siteSettingSchema.parse(payload);
      const updated = await deps.repo.upsert({
        key: DEFAULT_SITE_SETTING_KEY,
        create: { ...defaultRecord, ...data },
        update: data,
      });
      return updated;
    },

    /**
     * 更新 About 內容（僅寫入內容四欄，與主設定表單分離避免互相覆寫）。
     * 依 aboutAllowRawHtml 用對應 sanitizer 做 server 端淨化。
     */
    async updateAboutContent(
      payload: z.infer<typeof aboutContentSchema>
    ): Promise<SiteSettingRecord> {
      const data = aboutContentSchema.parse(payload);
      const rawContent = data.aboutContent ?? null;
      const sanitizedContent =
        rawContent == null ? null : sanitizeContentByMode(rawContent, data.aboutAllowRawHtml);
      const contentFields = {
        aboutTitle: data.aboutTitle ?? null,
        aboutContent: sanitizedContent,
        aboutAllowRawHtml: data.aboutAllowRawHtml,
        aboutShowRawHtmlToc: data.aboutShowRawHtmlToc,
      };
      const updated = await deps.repo.upsert({
        key: DEFAULT_SITE_SETTING_KEY,
        create: { ...defaultRecord, ...contentFields },
        update: contentFields,
      });
      return updated;
    },
  };
}
