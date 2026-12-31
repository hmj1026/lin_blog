import Link from "next/link";
import { ContentImage } from "@/components/content-image";
import { PostCard } from "@/components/post-card";
import { SectionHeader } from "@/components/section-header";
import { NewsletterAcquisition } from "@/components/newsletter-acquisition";
import { Badge } from "@/components/ui/badge";
import { CLASSIC_COPY_DEFAULTS, CLASSIC_HERO_IMAGE } from "@/lib/frontend/classic-copy";
import { toFrontendPost } from "@/lib/frontend/post";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";
import { publicCategoryPath } from "@/lib/utils/url";

/** 經典版首頁；文案來自站點設定。 */
export async function ClassicHome() {
  // 讀取失敗一律拋錯：回退成空白內容會被快取當成正常結果（ADR-0008）
  const [featuredRaw, latestRaw, categories, settings] = await Promise.all([
    postsQueries.listPublishedPosts({ featured: true, take: 2 }),
    postsQueries.listPublishedPosts({ take: 6 }),
    postsQueries.listActiveCategories({ showInNav: true, visibleOnly: true }),
    siteSettingsQueries.getOrCreateDefault(),
  ]);

  const featuredPosts = featuredRaw.map((post) => toFrontendPost(post, settings));
  const latestPosts = latestRaw.map((post) => toFrontendPost(post, settings));

  // 未設定或清空（空字串）都顯示預設內容；後台表單以同一份預設值呈現
  const heroBadge = settings.heroBadge || CLASSIC_COPY_DEFAULTS.heroBadge;
  const heroTitle = settings.heroTitle || CLASSIC_COPY_DEFAULTS.heroTitle;
  const heroSubtitle = settings.heroSubtitle || CLASSIC_COPY_DEFAULTS.heroSubtitle;
  const heroImage = settings.heroImage || CLASSIC_HERO_IMAGE;

  // 區塊標題（從 settings 讀取）
  const featuredTitle = settings.featuredTitle || CLASSIC_COPY_DEFAULTS.featuredTitle;
  const featuredDesc = settings.featuredDesc || CLASSIC_COPY_DEFAULTS.featuredDesc;
  const categoriesTitle = settings.categoriesTitle || CLASSIC_COPY_DEFAULTS.categoriesTitle;
  const categoriesDesc = settings.categoriesDesc || CLASSIC_COPY_DEFAULTS.categoriesDesc;
  const latestTitle = settings.latestTitle || CLASSIC_COPY_DEFAULTS.latestTitle;
  const latestDesc = settings.latestDesc || CLASSIC_COPY_DEFAULTS.latestDesc;

  return (
    <div className="space-y-20">
      {/* Hero Section */}
      <section className="relative overflow-hidden pt-10">
        <div className="section-shell grid items-center gap-12 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-4 py-2 text-xs font-semibold text-accent-600 shadow-card dark:bg-base-100 dark:border-base-200">
              {heroBadge}
            </div>
            <h1 className="font-display text-4xl leading-tight text-primary md:text-5xl md:leading-none">
              {heroTitle}
            </h1>
            <p className="max-w-2xl text-lg text-base-300 dark:text-base-600">
              {heroSubtitle}
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/blog"
                className="inline-flex items-center rounded-full bg-brand px-5 py-3 text-sm font-semibold text-white shadow-card transition hover:-translate-y-0.5"
              >
                閱讀最新文章
              </Link>
            </div>
            {/* 統計區塊 - 暫時隱藏
            <div className="flex flex-wrap gap-6 rounded-2xl border border-line bg-white/80 p-6 shadow-card backdrop-blur-sm dark:bg-base-100 dark:border-base-200">
              <div>
                <div className="text-3xl font-display text-primary">{statsArticles}</div>
                <div className="text-sm text-base-300 dark:text-base-600">深度文章</div>
              </div>
              <div>
                <div className="text-3xl font-display text-primary">{statsSubscribers}</div>
                <div className="text-sm text-base-300 dark:text-base-600">Newsletter 訂閱</div>
              </div>
              <div>
                <div className="text-3xl font-display text-primary">{statsRating}</div>
                <div className="text-sm text-base-300 dark:text-base-600">讀者評價</div>
              </div>
            </div>
            */}
          </div>
          <div className="relative">
            <div className="absolute inset-0 -left-10 -z-10 rotate-3 rounded-[36px] bg-linear-to-br from-orange-100 via-white to-sky-100 dark:from-orange-900/20 dark:via-base-75 dark:to-sky-900/20" />
            <div className="glass-card relative overflow-hidden rounded-[32px]">
              <div className="grid-overlay absolute inset-0 opacity-50" />
              <ContentImage
                src={heroImage}
                alt="Community hero"
                width={900}
                height={520}
                sizes="(min-width: 1024px) 480px, 100vw"
                className="h-auto w-full"
                priority
              />
              <div className="absolute bottom-0 left-0 right-0 bg-linear-to-t from-primary/90 to-transparent p-6 text-white dark:from-black/80 dark:via-black/50">
                <div className="flex items-center gap-3 text-xs uppercase tracking-[0.12em]">
                  <span className="h-1 w-12 rounded-full bg-orange-300" />
                  FEATURED STORY
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                  <Badge variant="accent">社群</Badge>
                  <span>讓讀者參與共創，形成內容飛輪</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Posts Section */}
      <section className="section-shell space-y-8">
        <SectionHeader
          eyebrow="Featured"
          title={featuredTitle}
          description={featuredDesc}
        />
        <div className="grid gap-6 lg:grid-cols-2">
          {featuredPosts.map((post) => (
            <PostCard key={post.slug} post={post} />
          ))}
        </div>
      </section>

      {/* Categories Section - 動態讀取分類 */}
      <section className="section-shell space-y-6">
        <SectionHeader
          eyebrow="Categories"
          title={categoriesTitle}
          description={categoriesDesc}
        />
        <div className="grid gap-6 md:grid-cols-3">
          {categories.map((category) => (
            <Link
              key={category.id}
              href={publicCategoryPath(category)}
              className="group rounded-2xl border border-line bg-white p-6 shadow-card transition hover:-translate-y-1 hover:shadow-soft dark:bg-base-100"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xl text-primary">{category.name}</h3>
                <span className="text-sm text-accent-600 transition group-hover:translate-x-1">閱讀</span>
              </div>
              {category.description && (
                <p className="mt-2 text-sm text-base-300 dark:text-base-600">{category.description}</p>
              )}
            </Link>
          ))}
        </div>
      </section>

      {/* Latest Posts Section */}
      <section className="section-shell space-y-6">
        <SectionHeader
          eyebrow="Latest"
          title={latestTitle}
          description={latestDesc}
        />
        <div className="grid gap-6 md:grid-cols-2">
          {latestPosts.slice(0, 4).map((post) => (
            <PostCard key={post.slug} post={post} />
          ))}
        </div>
      </section>

      {/* Newsletter Section - 全站共用開關與 fail-closed availability */}
      <NewsletterAcquisition className="section-shell" placement="HOME" />
    </div>
  );
}
