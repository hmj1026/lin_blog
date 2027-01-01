import Link from "next/link";
import type { ReactNode } from "react";
import { ContentImage } from "@/components/content-image";
import { HomeCaseText } from "@/components/home-case-text";
import { mobileFrame } from "@/components/mobile-frame";
import type { PostTile } from "@/lib/frontend/post";
import type { HomeSectionView } from "@/lib/server/storefront";
import { HOME_SECTION_LABELS } from "@/modules/site-appearance/client";

const PADDING = "px-5 py-8 md:px-8";
const CARD = "group block border border-line";

function TextLink({ label, href, className, children }: { label: string; href: string; className: string; children?: ReactNode }) {
  const content = <>{label}{children}</>;
  return href.startsWith("/")
    ? <Link href={href as never} className={className}>{content}</Link>
    : <a href={href} className={className}>{content}</a>;
}

/** 連結後的箭頭只是裝飾。 */
const Arrow = () => <span aria-hidden="true"> ↗</span>;

function Eyebrow({ text }: { text: string }) {
  return text ? <p className="text-xs uppercase tracking-[0.14em] text-base-300">{text}</p> : null;
}

function Sticker({ text, className = "" }: { text: string; className?: string }) {
  return text ? <p className={`notebook-sticker ${className}`}>{text}</p> : null;
}

/** 把貼紙貼在卡片左上角；放在連結外，不會成為連結名稱的一部分。 */
function Stickered({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="relative min-w-0">
      {children}
      <Sticker text={text} className="pointer-events-none absolute left-5 top-5 max-w-[80%]" />
    </div>
  );
}

/** 圖框一律 1:1，圖片完整顯示。沒有封面時不呼叫，卡片改以文字呈現，不留空白圖框。 */
function Cover({ post, sizes, className }: { post: PostTile & { image: string }; sizes: string; className: string }) {
  return (
    <div data-cover className={`relative aspect-square bg-base-100 overflow-hidden ${className}`}>
      <ContentImage src={post.image} alt={post.imageAlt ?? ""} fill sizes={sizes} className="object-contain" />
    </div>
  );
}
const hasCover = (post: PostTile): post is PostTile & { image: string } => Boolean(post.image);

function CardText({ post, category = post.category, className = "", titleClass = "text-base" }: {
  post: PostTile; category?: string | null; className?: string; titleClass?: string;
}) {
  return (
    <div className={`min-w-0 space-y-1 ${className}`}>
      {category && <p className="text-xs text-purple">{category}</p>}
      <h3 className={`notebook-serif text-balance leading-snug text-primary underline-offset-4 group-hover:underline ${titleClass}`}>
        {post.title}
      </h3>
    </div>
  );
}

/** 區塊外框與標題列；沒有標題時改以區塊名稱供輔助科技辨識。 */
function Section({ section, className = "", children }: { section: HomeSectionView; className?: string; children: ReactNode }) {
  const { key, eyebrow, title, description, links } = section;
  return (
    <section data-home-section={key} aria-label={title || HOME_SECTION_LABELS[key]} className={`border-t border-line first:border-t-0 ${PADDING} ${className}`}>
      {(eyebrow || title || description || links.length > 0) && (
        <div className="mb-4 flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
          <div className="min-w-0 space-y-1">
            <Eyebrow text={eyebrow} />
            {title && <h2 className="text-2xl text-primary">{title}</h2>}
            {description && <p className="text-sm text-base-300">{description}</p>}
          </div>
          {links.map((link) => (
            <TextLink key={link.label} {...link} className="py-1 text-sm text-primary underline-offset-4 hover:underline"><Arrow /></TextLink>
          ))}
        </div>
      )}
      {children}
    </section>
  );
}

function Hero({ section }: { section: HomeSectionView }) {
  const { eyebrow, sticker, title, description, image, imageAlt, links } = section;
  return (
    <section data-home-section="hero" aria-label={title || HOME_SECTION_LABELS.hero} className={`notebook-dots bg-base-100 ${PADDING} md:py-11 lg:px-12`}>
      <div className={`grid items-center gap-8 ${image ? "md:grid-cols-[1.1fr_0.9fr]" : ""}`}>
        <div className="min-w-0 space-y-4">
          <Eyebrow text={eyebrow} />
          {title && (
            <h1 className="notebook-serif text-balance text-3xl leading-normal text-primary lg:text-[2.6rem] lg:leading-[1.45]">
              <span className="notebook-mark">{title}</span>
            </h1>
          )}
          {description && <p className="max-w-md whitespace-pre-line text-sm leading-7 text-base-600">{description}</p>}
          {links.map((link) => (
            <TextLink key={link.label} {...link} className="mr-4 inline-flex min-h-11 items-center bg-brand px-5 text-sm font-semibold text-white hover:opacity-90">
              <Arrow />
            </TextLink>
          ))}
          {!image && <Sticker text={sticker} />}
        </div>
        {image && (
          <div className="relative order-first mx-auto w-full max-w-sm px-3 pt-3 md:order-none">
            <div className="notebook-photo notebook-tape">
              <div className="relative aspect-square bg-base-100">
                <ContentImage src={image} alt={imageAlt} fill sizes="(min-width: 768px) 400px, 90vw" className="object-contain" priority />
              </div>
            </div>
            <Sticker text={sticker} className="absolute -bottom-3 right-0 max-w-[80%]" />
          </div>
        )}
      </div>
    </section>
  );
}

/** 一大兩小：右欄兩張直式卡片疊起來約與大卡等高。兩篇時等寬並排，一篇時圖文並排。 */
function Featured({ section }: { section: HomeSectionView }) {
  const [first, ...rest] = section.posts;
  const columns = rest.length > 1 ? "md:grid-cols-[2.2fr_1fr]" : rest.length ? "md:grid-cols-2" : "";
  const single = !rest.length && hasCover(first);
  return (
    <Section section={section}>
      <div className={`grid gap-4 ${columns}`}>
        <Stickered text={section.sticker}>
          <Link href={first.href as never} className={`${CARD} h-full bg-[var(--notebook-mint)] ${single ? "grid items-center md:grid-cols-2" : `flex flex-col ${first.image ? "" : "justify-end"}`}`}>
            {hasCover(first) && <Cover post={first} sizes="(min-width: 768px) 680px, 100vw" className="w-full" />}
            <CardText post={first} className={`p-5 ${first.image ? "my-auto" : ""} ${section.sticker && !first.image ? "pt-14" : ""}`} titleClass="text-xl lg:text-2xl" />
          </Link>
        </Stickered>
        {rest.length > 0 && (
          <ul className="grid gap-3">
            {rest.map((post) => (
              <li key={post.href} className="grid">
                <Link href={post.href as never} className={`${CARD} flex items-center gap-3 bg-base-50 p-3 md:flex-col md:items-stretch`}>
                  {hasCover(post) && <Cover post={post} sizes={`(min-width: 768px) ${rest.length > 1 ? 300 : 480}px, 80px`} className="w-20 shrink-0 md:w-full" />}
                  <CardText post={post} />
                </Link>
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
    <Section section={section}>
      <ul className="flex flex-wrap gap-2">
        {section.topics.map((topic) => (
          <li key={topic.href}>
            <TextLink {...topic} className="inline-flex min-h-10 items-center rounded-full border border-control bg-surface px-4 text-sm text-primary hover:bg-brand hover:text-white" />
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** 一大多小；清單分兩欄，落單的最後一則佔滿整列。 */
function Latest({ section }: { section: HomeSectionView }) {
  const [first, ...rest] = section.posts;
  const cover = hasCover(first);
  return (
    <Section section={section} className="bg-base-50">
      <Stickered text={section.sticker}>
        <Link href={first.href as never} className={`${CARD} bg-surface p-3 ${cover ? "grid items-center gap-4 md:grid-cols-2 md:gap-6" : ""}`}>
          {hasCover(first) && <Cover post={first} sizes="(min-width: 768px) 500px, 100vw" className="w-full" />}
          <CardText post={first} className={`p-2 ${section.sticker && !cover ? "pt-12" : ""}`} titleClass="text-xl lg:text-2xl" />
        </Link>
      </Stickered>
      {rest.length > 0 && (
        <ul className="mt-3 grid gap-x-6 md:grid-cols-2">
          {rest.map((post) => (
            <li key={post.href} className="border-b border-line md:[&:last-child:nth-child(odd)]:col-span-2">
              <Link href={post.href as never} className="group flex min-h-14 items-center justify-between gap-3 py-2">
                <CardText post={post} titleClass="text-sm" />
                <span aria-hidden="true" className="text-purple">↗</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function About({ section }: { section: HomeSectionView }) {
  const { eyebrow, title, description, image, imageAlt, links } = section;
  return (
    <section data-home-section="about" aria-label={title || HOME_SECTION_LABELS.about} className={`border-t border-line bg-base-100 ${PADDING}`}>
      <div className={`grid items-center gap-7 ${image ? "md:grid-cols-[34%_1fr]" : ""}`}>
        {image && (
          <div className="mx-auto w-full max-w-sm px-2 pt-3">
            <div className="notebook-photo notebook-tape -rotate-3">
              <div className="relative aspect-square bg-base-100">
                <ContentImage src={image} alt={imageAlt} fill sizes="(min-width: 768px) 340px, 90vw" className="object-contain" />
              </div>
            </div>
          </div>
        )}
        <div className="min-w-0 space-y-3">
          <Eyebrow text={eyebrow} />
          {title && <h2 className="text-2xl text-primary">{title}</h2>}
          {description && <p className="max-w-2xl whitespace-pre-line text-sm leading-7 text-base-600">{description}</p>}
          {links.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 text-sm">
              {links.map((link) => (
                <li key={link.label}>
                  <TextLink {...link} className="inline-flex min-h-11 items-center text-purple underline underline-offset-4"><Arrow /></TextLink>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function Life({ section }: { section: HomeSectionView }) {
  return (
    <Section section={section} className="bg-[var(--notebook-blush)]">
      <ul className="grid gap-4 md:grid-cols-3">
        {section.posts.map((post) => (
          <li key={post.href} className="min-w-0">
            <Link href={post.href as never} className="group block">
              {hasCover(post) && (
                <div className="notebook-tape relative">
                  <Cover post={post} sizes="(min-width: 768px) 340px, 100vw" className="w-full" />
                </div>
              )}
              <CardText post={post} category={null} className={hasCover(post) ? "mt-2" : "border border-line bg-surface p-4"} titleClass="text-sm" />
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** 指定的一筆案例；沒有封面時只呈現文字，貼紙貼在卡片上。 */
function FeaturedCase({ section }: { section: HomeSectionView }) {
  const item = section.featuredCase;
  if (!item) return null;
  return (
    <Section section={section}>
      <Stickered text={section.sticker}>
        <Link href={item.href as never} className={`${CARD} items-center gap-5 bg-[var(--notebook-mint)] p-5 ${item.image ? "grid md:grid-cols-2" : ""} ${section.sticker && !item.image ? "pt-14" : ""}`}>
          {item.image && (
            <div data-cover {...mobileFrame(item.imageMobile)} className="relative mx-auto aspect-video bg-base-100 w-full max-w-md overflow-hidden">
              <ContentImage src={item.image} mobile={item.imageMobile} alt={item.imageAlt} fill sizes="(min-width: 768px) 448px, 100vw" className="object-contain" />
            </div>
          )}
          <HomeCaseText item={item} titleClass="notebook-serif text-xl lg:text-2xl" />
        </Link>
      </Stickered>
    </Section>
  );
}

const SECTIONS: Record<HomeSectionView["key"], (props: { section: HomeSectionView }) => ReactNode> = {
  hero: Hero, featured: Featured, topics: Topics, latest: Latest, cases: FeaturedCase, about: About, life: Life,
};

/** 筆記風首頁；區塊的順序與內容由後台決定。 */
export function NotebookHome({ siteName, sections }: { siteName: string; sections: HomeSectionView[] }) {
  return (
    <div data-flush-bottom>
      {!sections.some((section) => section.key === "hero" && section.title) && <h1 className="sr-only">{siteName}</h1>}
      {sections.map((section) => {
        const Component = SECTIONS[section.key];
        return <Component key={section.key} section={section} />;
      })}
    </div>
  );
}
