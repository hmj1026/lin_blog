import { prisma } from "@/lib/db";
import { afterActiveDelivery } from "@/modules/newsletter/application/delivery-coordination";
import { assertNoActiveDelivery } from "@/modules/newsletter/delivery-lock";
import { SINGLETON_ID, withRevision } from "@/modules/revisions/record";
import type { SiteSettingsRepository, SiteSettingRecord } from "../../application/ports";
import { assertReferencedMediaUsable, lockMediaReferencesShared } from "@/lib/media-reference-lock";

/**
 * 將 Prisma 結果轉換為 SiteSettingRecord
 */
function toRecord(data: {
  showBlogLink: boolean;
  showCases: boolean;
  showSearchEntry: boolean;
  showFooterSocial: boolean;
  showFooterNewsletter: boolean;
  siteName: string | null;
  authorName: string | null;
  authorTitle: string | null;
  authorAvatar: string | null;
  brandLogo: string | null;
  siteTagline: string | null;
  siteDescription: string | null;
  contactEmail: string | null;
  copyrightText: string | null;
  heroBadge: string | null;
  heroTitle: string | null;
  heroSubtitle: string | null;
  heroImage: string | null;
  statsArticles: string | null;
  statsSubscribers: string | null;
  statsRating: string | null;
  featuredTitle: string | null;
  featuredDesc: string | null;
  categoriesTitle: string | null;
  categoriesDesc: string | null;
  latestTitle: string | null;
  latestDesc: string | null;
  communityTitle: string | null;
  communityDesc: string | null;
  showNewsletter: boolean;
  newsletterEmailEnabled: boolean;
  newsletterRetentionDays: number;
  newsletterDailyLimit: number;
  newsletterMonthlyLimit: number;
  newsletterBackfillDailyLimit: number;
  newsletterTitle: string | null;
  newsletterDesc: string | null;
  newsletterConfirmHint: string | null;
  showContact: boolean;
  contactTitle: string | null;
  contactDesc: string | null;
  showFacebook: boolean;
  facebookUrl: string | null;
  showInstagram: boolean;
  instagramUrl: string | null;
  showThreads: boolean;
  threadsUrl: string | null;
  showLine: boolean;
  lineUrl: string | null;
  showAbout: boolean;
  aboutTitle: string | null;
  aboutContent: string | null;
  aboutAllowRawHtml: boolean;
  aboutShowRawHtmlToc: boolean;
  aboutSeoTitle: string | null;
  aboutSeoDescription: string | null;
  aboutHideTitle: boolean;
  aboutExcerpt: string | null;
  aboutPortrait: string | null;
  aboutPortraitAlt: string | null;
}): SiteSettingRecord {
  return {
    showBlogLink: data.showBlogLink,
    showCases: data.showCases,
    showSearchEntry: data.showSearchEntry,
    showFooterSocial: data.showFooterSocial,
    showFooterNewsletter: data.showFooterNewsletter,
    siteName: data.siteName,
    authorName: data.authorName,
    authorTitle: data.authorTitle,
    authorAvatar: data.authorAvatar,
    brandLogo: data.brandLogo,
    siteTagline: data.siteTagline,
    siteDescription: data.siteDescription,
    contactEmail: data.contactEmail,
    copyrightText: data.copyrightText,
    heroBadge: data.heroBadge,
    heroTitle: data.heroTitle,
    heroSubtitle: data.heroSubtitle,
    heroImage: data.heroImage,
    statsArticles: data.statsArticles,
    statsSubscribers: data.statsSubscribers,
    statsRating: data.statsRating,
    featuredTitle: data.featuredTitle,
    featuredDesc: data.featuredDesc,
    categoriesTitle: data.categoriesTitle,
    categoriesDesc: data.categoriesDesc,
    latestTitle: data.latestTitle,
    latestDesc: data.latestDesc,
    communityTitle: data.communityTitle,
    communityDesc: data.communityDesc,
    showNewsletter: data.showNewsletter,
    newsletterEmailEnabled: data.newsletterEmailEnabled,
    newsletterRetentionDays: data.newsletterRetentionDays,
    newsletterDailyLimit: data.newsletterDailyLimit,
    newsletterMonthlyLimit: data.newsletterMonthlyLimit,
    newsletterBackfillDailyLimit: data.newsletterBackfillDailyLimit,
    newsletterTitle: data.newsletterTitle,
    newsletterDesc: data.newsletterDesc,
    newsletterConfirmHint: data.newsletterConfirmHint,
    showContact: data.showContact,
    contactTitle: data.contactTitle,
    contactDesc: data.contactDesc,
    showFacebook: data.showFacebook,
    facebookUrl: data.facebookUrl,
    showInstagram: data.showInstagram,
    instagramUrl: data.instagramUrl,
    showThreads: data.showThreads,
    threadsUrl: data.threadsUrl,
    showLine: data.showLine,
    lineUrl: data.lineUrl,
    showAbout: data.showAbout,
    aboutTitle: data.aboutTitle,
    aboutContent: data.aboutContent,
    aboutAllowRawHtml: data.aboutAllowRawHtml,
    aboutShowRawHtmlToc: data.aboutShowRawHtmlToc,
    aboutSeoTitle: data.aboutSeoTitle,
    aboutSeoDescription: data.aboutSeoDescription,
    aboutHideTitle: data.aboutHideTitle,
    aboutExcerpt: data.aboutExcerpt,
    aboutPortrait: data.aboutPortrait,
    aboutPortraitAlt: data.aboutPortraitAlt,
  };
}

export const siteSettingsRepositoryPrisma: SiteSettingsRepository = {
  async getByKey(key) {
    const result = await prisma.siteSetting.findUnique({ where: { key } });
    if (!result) return null;
    return toRecord(result);
  },

  async create(params) {
    const result = await prisma.siteSetting.create({ data: { key: params.key } });
    return toRecord(result);
  },

  async upsert(params) {
    // 與媒體刪除方共享 advisory lock 互斥，避免在確認媒體無引用後、刪除前寫入新的引用。
    const result = await afterActiveDelivery(() => prisma.$transaction((tx) => withRevision(tx, { id: SINGLETON_ID, ...params.revision }, () => (
      tx.siteSetting.findUnique({ where: { key: params.key } })
    ), async () => {
      if (params.update.newsletterEmailEnabled === false) {
        await tx.$queryRaw`SELECT "key" FROM "SiteSetting" WHERE "key" = ${params.key} FOR UPDATE`;
        await assertNoActiveDelivery(tx);
      }
      await lockMediaReferencesShared(tx);
      // 取鎖後重驗：引用的媒體若已被（先行提交的）刪除交易軟刪除，須拒絕寫入。
      await assertReferencedMediaUsable(tx, [
        params.create.heroImage,
        params.create.authorAvatar,
        params.create.brandLogo,
        params.create.aboutContent,
        params.create.aboutPortrait,
        params.update.heroImage,
        params.update.authorAvatar,
        params.update.brandLogo,
        params.update.aboutContent,
        params.update.aboutPortrait,
      ]);
      return tx.siteSetting.upsert({
      where: { key: params.key },
      create: {
        key: params.key,
        showBlogLink: params.create.showBlogLink ?? true,
        showCases: params.create.showCases ?? true,
        showSearchEntry: params.create.showSearchEntry ?? true,
        showFooterSocial: params.create.showFooterSocial ?? true,
        showFooterNewsletter: params.create.showFooterNewsletter ?? true,
        siteName: params.create.siteName,
        authorName: params.create.authorName,
        authorTitle: params.create.authorTitle,
        authorAvatar: params.create.authorAvatar,
        brandLogo: params.create.brandLogo,
        siteTagline: params.create.siteTagline,
        siteDescription: params.create.siteDescription,
        contactEmail: params.create.contactEmail,
        copyrightText: params.create.copyrightText,
        heroBadge: params.create.heroBadge,
        heroTitle: params.create.heroTitle,
        heroSubtitle: params.create.heroSubtitle,
        heroImage: params.create.heroImage,
        statsArticles: params.create.statsArticles,
        statsSubscribers: params.create.statsSubscribers,
        statsRating: params.create.statsRating,
        featuredTitle: params.create.featuredTitle,
        featuredDesc: params.create.featuredDesc,
        categoriesTitle: params.create.categoriesTitle,
        categoriesDesc: params.create.categoriesDesc,
        latestTitle: params.create.latestTitle,
        latestDesc: params.create.latestDesc,
        communityTitle: params.create.communityTitle,
        communityDesc: params.create.communityDesc,
        showNewsletter: params.create.showNewsletter ?? false,
        newsletterEmailEnabled: params.create.newsletterEmailEnabled ?? false,
        newsletterRetentionDays: params.create.newsletterRetentionDays,
        newsletterDailyLimit: params.create.newsletterDailyLimit,
        newsletterMonthlyLimit: params.create.newsletterMonthlyLimit,
        newsletterBackfillDailyLimit: params.create.newsletterBackfillDailyLimit,
        newsletterTitle: params.create.newsletterTitle,
        newsletterDesc: params.create.newsletterDesc,
        newsletterConfirmHint: params.create.newsletterConfirmHint,
        showContact: params.create.showContact ?? false,
        contactTitle: params.create.contactTitle,
        contactDesc: params.create.contactDesc,
        showFacebook: params.create.showFacebook ?? false,
        facebookUrl: params.create.facebookUrl,
        showInstagram: params.create.showInstagram ?? false,
        instagramUrl: params.create.instagramUrl,
        showThreads: params.create.showThreads ?? false,
        threadsUrl: params.create.threadsUrl,
        showLine: params.create.showLine ?? false,
        lineUrl: params.create.lineUrl,
        showAbout: params.create.showAbout ?? false,
        aboutTitle: params.create.aboutTitle,
        aboutContent: params.create.aboutContent,
        aboutAllowRawHtml: params.create.aboutAllowRawHtml ?? false,
        aboutShowRawHtmlToc: params.create.aboutShowRawHtmlToc ?? false,
        aboutSeoTitle: params.create.aboutSeoTitle,
        aboutSeoDescription: params.create.aboutSeoDescription,
        aboutHideTitle: params.create.aboutHideTitle ?? false,
        aboutExcerpt: params.create.aboutExcerpt,
        aboutPortrait: params.create.aboutPortrait,
        aboutPortraitAlt: params.create.aboutPortraitAlt,
      },
      update: {
        showBlogLink: params.update.showBlogLink,
        showCases: params.update.showCases,
        showSearchEntry: params.update.showSearchEntry,
        showFooterSocial: params.update.showFooterSocial,
        showFooterNewsletter: params.update.showFooterNewsletter,
        siteName: params.update.siteName,
        authorName: params.update.authorName,
        authorTitle: params.update.authorTitle,
        authorAvatar: params.update.authorAvatar,
        brandLogo: params.update.brandLogo,
        siteTagline: params.update.siteTagline,
        siteDescription: params.update.siteDescription,
        contactEmail: params.update.contactEmail,
        copyrightText: params.update.copyrightText,
        heroBadge: params.update.heroBadge,
        heroTitle: params.update.heroTitle,
        heroSubtitle: params.update.heroSubtitle,
        heroImage: params.update.heroImage,
        statsArticles: params.update.statsArticles,
        statsSubscribers: params.update.statsSubscribers,
        statsRating: params.update.statsRating,
        featuredTitle: params.update.featuredTitle,
        featuredDesc: params.update.featuredDesc,
        categoriesTitle: params.update.categoriesTitle,
        categoriesDesc: params.update.categoriesDesc,
        latestTitle: params.update.latestTitle,
        latestDesc: params.update.latestDesc,
        communityTitle: params.update.communityTitle,
        communityDesc: params.update.communityDesc,
        showNewsletter: params.update.showNewsletter,
        newsletterEmailEnabled: params.update.newsletterEmailEnabled,
        newsletterRetentionDays: params.update.newsletterRetentionDays,
        newsletterDailyLimit: params.update.newsletterDailyLimit,
        newsletterMonthlyLimit: params.update.newsletterMonthlyLimit,
        newsletterBackfillDailyLimit: params.update.newsletterBackfillDailyLimit,
        newsletterTitle: params.update.newsletterTitle,
        newsletterDesc: params.update.newsletterDesc,
        newsletterConfirmHint: params.update.newsletterConfirmHint,
        showContact: params.update.showContact,
        contactTitle: params.update.contactTitle,
        contactDesc: params.update.contactDesc,
        showFacebook: params.update.showFacebook,
        facebookUrl: params.update.facebookUrl,
        showInstagram: params.update.showInstagram,
        instagramUrl: params.update.instagramUrl,
        showThreads: params.update.showThreads,
        threadsUrl: params.update.threadsUrl,
        showLine: params.update.showLine,
        lineUrl: params.update.lineUrl,
        showAbout: params.update.showAbout,
        aboutTitle: params.update.aboutTitle,
        aboutContent: params.update.aboutContent,
        aboutAllowRawHtml: params.update.aboutAllowRawHtml,
        aboutShowRawHtmlToc: params.update.aboutShowRawHtmlToc,
        aboutSeoTitle: params.update.aboutSeoTitle,
        aboutSeoDescription: params.update.aboutSeoDescription,
        aboutHideTitle: params.update.aboutHideTitle,
        aboutExcerpt: params.update.aboutExcerpt,
        aboutPortrait: params.update.aboutPortrait,
        aboutPortraitAlt: params.update.aboutPortraitAlt,
      },
      });
    })));
    return toRecord(result);
  },
};
