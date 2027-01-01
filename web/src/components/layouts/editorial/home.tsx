import Link from "next/link";
import type { ReactNode } from "react";
import { ContentImage } from "@/components/content-image";
import { HomeCaseText } from "@/components/home-case-text";
import { mobileFrame } from "@/components/mobile-frame";
import type { PostTile } from "@/lib/frontend/post";
import type { HomeSectionView } from "@/lib/server/storefront";
import { HOME_SECTION_LABELS } from "@/modules/site-appearance/client";

/** 沒有封面時的底色，依序輪替。 */
const TINTS = ["bg-[#a9aea7]", "bg-[#e8ccca]", "bg-[#c7b7a7]", "bg-[#eae6dc]", "bg-[#c5bbb8]", "bg-[#d9ded5]"];

const HEADING = "font-display text-2xl font-semibold text-primary lg:text-3xl";

/** 圖框一律 1:1，圖片完整顯示。 */
const TILES = {
  large: {
    link: "block", cover: "w-full", text: "mt-4", title: "text-xl lg:text-2xl",
    sizes: "(min-width: 768px) 560px, 100vw",
  },
  single: {
    link: "grid items-center gap-4 md:grid-cols-2 md:gap-8", cover: "w-full", text: "", title: "text-xl lg:text-2xl",
    sizes: "(min-width: 768px) 560px, 100vw",
  },
  row: {
    link: "flex items-center gap-5", cover: "w-28 shrink-0 md:w-36 lg:w-60", text: "", title: "text-base lg:text-lg",
    sizes: "(min-width: 1024px) 240px, (min-width: 768px) 144px, 112px",
  },
  grid: {
    link: "flex items-center gap-4 md:block", cover: "w-28 shrink-0 md:w-full", text: "md:mt-4", title: "text-base md:text-lg md:leading-7",
    sizes: "(min-width: 768px) 340px, 112px",
  },
} as const;

function Tile({ post, index, variant, category = post.category }: {
  post: PostTile;
  index: number;
  variant: keyof typeof TILES;
  category?: string | null;
}) {
  const style = TILES[variant];
  return (
    <Link href={post.href as never} className={`group ${style.link}`}>
      <div className={`relative aspect-square overflow-hidden ${style.cover} ${TINTS[index % TINTS.length]} ${post.image ? "" : "dark:opacity-30"}`}>
        {post.image && (
          <ContentImage
            src={post.image}
            alt={post.imageAlt ?? ""}
            fill
            sizes={style.sizes}
            className="object-contain transition duration-500 motion-safe:group-hover:scale-105"
          />
        )}
      </div>
      <div className={`min-w-0 space-y-1 ${style.text}`}>
        {category && <p className="text-sm text-base-300">{category}</p>}
        <h3 className={`text-balance font-semibold leading-snug text-primary group-hover:underline group-hover:underline-offset-4 ${style.title}`}>
          {post.title}
        </h3>
      </div>
    </Link>
  );
}

function TextLink({ label, href, className = "underline-offset-4 hover:underline" }: { label: string; href: string; className?: string }) {
  return href.startsWith("/")
    ? <Link href={href as never} className={className}>{label}</Link>
    : <a href={href} className={className}>{label}</a>;
}

function Eyebrow({ text }: { text: string }) {
  return text ? <p className="text-sm tracking-wide text-base-300">{text}</p> : null;
}

/** 後台選填的貼紙文字。 */
function Sticker({ text }: { text: string }) {
  return text ? <p className="inline-block -rotate-2 bg-[#e8ccca] px-3 py-1 text-xs italic text-[#3a2f28]">{text}</p> : null;
}

/** 區塊外框；沒有標題時改以區塊名稱供輔助科技辨識。 */
function Section({ section, className = "", heading = true, children }: {
  section: HomeSectionView;
  className?: string;
  heading?: boolean;
  children: ReactNode;
}) {
  const { key, eyebrow, sticker, title, description, links } = section;
  return (
    <section data-home-section={key} aria-label={title || HOME_SECTION_LABELS[key]} className={className}>
      <div className="section-shell py-10">
        {heading && (eyebrow || sticker || title || description || links.length > 0) && (
          <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div className="space-y-2">
              <Eyebrow text={eyebrow} />
              <Sticker text={sticker} />
              {title && <h2 className={HEADING}>{title}</h2>}
              {description && <p className="text-base-300">{description}</p>}
            </div>
            {links.map((link) => <TextLink key={link.label} {...link} className="py-1 text-sm text-base-300 underline-offset-4 hover:underline" />)}
          </div>
        )}
        {children}
      </div>
    </section>
  );
}

function Hero({ section }: { section: HomeSectionView }) {
  const { eyebrow, sticker, title, description, image, imageAlt, links } = section;
  const buttons = links.map((link) => (
    <TextLink key={link.label} {...link} className="inline-flex min-h-11 items-center bg-brand px-6 text-sm font-semibold text-white transition hover:opacity-90" />
  ));
  return (
    <Section section={section} heading={false} className="bg-base-100">
      <div className={`grid items-center gap-8 ${image ? "md:grid-cols-[1.2fr_1fr] lg:gap-14" : "lg:min-h-[320px]"}`}>
        <div className="space-y-5">
          <Eyebrow text={eyebrow} />
          {title && <h1 className="text-balance font-display text-3xl font-semibold leading-tight text-primary lg:text-5xl lg:leading-tight">{title}</h1>}
          {description && <p className="max-w-xl whitespace-pre-line text-base-600 lg:text-lg">{description}</p>}
          {buttons.length > 1 ? <div className="flex flex-wrap gap-3">{buttons}</div> : buttons}
          <Sticker text={sticker} />
        </div>
        {image && (
          <div className="relative mx-auto aspect-square w-full max-w-md overflow-hidden bg-[#d9ded5]">
            <ContentImage src={image} alt={imageAlt} fill sizes="(min-width: 768px) 480px, 100vw" className="object-contain" priority />
          </div>
        )}
      </div>
    </Section>
  );
}

/** 一大兩小；不足三篇時改變欄位配置，不留空格。 */
function Featured({ section }: { section: HomeSectionView }) {
  const [first, ...rest] = section.posts;
  const paired = rest.length === 1;
  return (
    <Section section={section}>
      <div className={`grid gap-8 lg:gap-12 ${paired ? "md:grid-cols-2" : rest.length ? "md:grid-cols-[1.15fr_1fr]" : ""}`}>
        <Tile post={first} index={0} variant={rest.length ? "large" : "single"} />
        {rest.length > 0 && (
          <ul className="divide-y divide-line">
            {rest.map((post, index) => (
              <li key={post.href} className={paired ? "" : "py-5 first:pt-0"}>
                <Tile post={post} index={index + 1} variant={paired ? "large" : "row"} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}

function Topics({ section }: { section: HomeSectionView }) {
  return (
    <Section section={section} className="bg-[#eae6dc] dark:bg-base-50">
      <ul className="flex flex-wrap gap-3">
        {section.topics.map((topic) => (
          <li key={topic.href}>
            <TextLink {...topic} className="inline-flex min-h-10 items-center rounded-full border border-base-300 px-4 text-sm text-primary transition hover:bg-brand hover:text-white" />
          </li>
        ))}
      </ul>
    </Section>
  );
}

function PostGrid({ section, className, showCategory = true }: { section: HomeSectionView; className?: string; showCategory?: boolean }) {
  return (
    <Section section={section} className={className}>
      <ul className="grid gap-5 md:grid-cols-3 md:gap-x-6 md:gap-y-9">
        {section.posts.map((post, index) => (
          <li key={post.href}><Tile post={post} index={index} variant="grid" category={showCategory ? post.category : null} /></li>
        ))}
      </ul>
    </Section>
  );
}

/** 指定的一筆案例；沒有封面時只呈現文字。 */
function FeaturedCase({ section }: { section: HomeSectionView }) {
  const item = section.featuredCase;
  if (!item) return null;
  return (
    <Section section={section}>
      <Link href={item.href as never} className={`group grid items-center gap-6 border border-line bg-surface p-5 ${item.image ? "md:grid-cols-2 lg:gap-10" : ""}`}>
        {item.image && (
          <div {...mobileFrame(item.imageMobile)} className="relative mx-auto aspect-video w-full max-w-md overflow-hidden bg-base-100">
            <ContentImage src={item.image} mobile={item.imageMobile} alt={item.imageAlt} fill sizes="(min-width: 768px) 500px, 100vw" className="object-contain" />
          </div>
        )}
        <HomeCaseText item={item} titleClass="text-xl font-semibold lg:text-2xl" />
      </Link>
    </Section>
  );
}

function About({ section }: { section: HomeSectionView }) {
  const { eyebrow, sticker, title, description, image, imageAlt, links } = section;
  return (
    <Section section={section} heading={false} className="bg-base-100">
      <div className={`grid items-center gap-8 ${image ? "md:grid-cols-[2fr_3fr] md:gap-12" : ""}`}>
        {image && (
          <div className="relative mx-auto aspect-square w-full max-w-sm overflow-hidden bg-[#c7b7a7]">
            <ContentImage src={image} alt={imageAlt} fill sizes="(min-width: 768px) 430px, 100vw" className="object-contain" />
          </div>
        )}
        <div className="space-y-4">
          <Eyebrow text={eyebrow} />
          <Sticker text={sticker} />
          {title && <h2 className={HEADING}>{title}</h2>}
          {description && <p className="max-w-2xl whitespace-pre-line text-base-600">{description}</p>}
          {links.length > 0 && (
            <ul className="flex flex-wrap divide-x divide-base-300 text-sm">
              {links.map((link) => <li key={link.label} className="px-4 first:pl-0"><TextLink {...link} /></li>)}
            </ul>
          )}
        </div>
      </div>
    </Section>
  );
}

function renderSection(section: HomeSectionView) {
  switch (section.key) {
    case "hero": return <Hero key={section.key} section={section} />;
    case "featured": return <Featured key={section.key} section={section} />;
    case "topics": return <Topics key={section.key} section={section} />;
    case "latest": return <PostGrid key={section.key} section={section} />;
    case "cases": return <FeaturedCase key={section.key} section={section} />;
    case "about": return <About key={section.key} section={section} />;
    case "life": return <PostGrid key={section.key} section={section} showCategory={false} className="bg-[#f9f2f2] dark:bg-[#2a2022]" />;
  }
}

/** 編輯風首頁；區塊的順序與內容由後台決定。 */
export function EditorialHome({ siteName, sections }: { siteName: string; sections: HomeSectionView[] }) {
  return (
    <div data-flush-bottom className="bg-base-75">
      {!sections.some((section) => section.key === "hero" && section.title) && <h1 className="sr-only">{siteName}</h1>}
      {sections.map(renderSection)}
    </div>
  );
}
