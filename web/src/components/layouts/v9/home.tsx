import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { ContentImage } from "@/components/content-image";
import { Actions, LayoutImage, SmartLink } from "@/components/layouts/v9/parts";
import type { V9Block, V9Card } from "@/lib/server/storefront-v9";
import { ANONYMOUS_CASE_LABEL } from "@/modules/posts/client";
import { LAYOUT_BLOCK_LABELS } from "@/modules/site-appearance/client";

type Block<K extends V9Block["key"]> = Extract<V9Block, { key: K }>;
/** priority 表示這一區有第一屏的圖片。 */
type Props<K extends V9Block["key"]> = { block: Block<K>; priority: boolean };

/** 草稿預覽以共用首頁的區塊名稱對應編輯欄位；文章內容使用「編輯精選」的欄位。 */
const sectionKey = (key: V9Block["key"]) => (key === "content" ? "featured" : key);

function Section({ block, tone = "", children }: { block: V9Block; tone?: string; children: ReactNode }) {
  return (
    <section data-home-section={sectionKey(block.key)} aria-label={block.title || LAYOUT_BLOCK_LABELS[block.key]} className={`v9-section ${tone}`}>
      {children}
    </section>
  );
}

const Eyebrow = ({ text }: { text: string }) => (text ? <p className="v9-eyebrow">{text}</p> : null);

function Head({ block: { eyebrow, title, description, links } }: { block: V9Block }) {
  if (!eyebrow && !title && !description && !links.length) return null;
  return (
    <div className="v9-head">
      <div>
        <Eyebrow text={eyebrow} />
        {title && <h2>{title}</h2>}
        {description && <p className="v9-text">{description}</p>}
      </div>
      {links.map(({ label, href }) => (
        <SmartLink key={label} href={href} className="v9-more"><span>{label} <span aria-hidden="true">→</span></span></SmartLink>
      ))}
    </div>
  );
}

function Hero({ block, priority }: Props<"hero">) {
  const { eyebrow, title, description, links, image } = block;
  return (
    <section data-home-section="hero" aria-label={title || LAYOUT_BLOCK_LABELS.hero} className={`v9-hero ${image ? "is-pic" : ""}`}>
      {image && <LayoutImage image={image} sizes="100vw" priority={priority} />}
      {(eyebrow || title || description || links.length > 0) && (
        <div className="v9-copy">
          <Eyebrow text={eyebrow} />
          {title && <h1>{title}</h1>}
          {description && <p className="v9-text">{description}</p>}
          <Actions links={links} mainFirst />
        </div>
      )}
    </section>
  );
}

/** 沒有封面的文章以標題色塊代替；連結內已有標題，色塊不進輔助科技。 */
function Cover({ post, sizes, priority }: { post: V9Card; sizes: string; priority?: boolean }) {
  return post.image ? (
    <div className="v9-cover"><ContentImage src={post.image} alt={post.imageAlt ?? ""} fill sizes={sizes} priority={priority} /></div>
  ) : (
    <div className="v9-cover is-text" data-cover-text aria-hidden="true"><span>{post.title}</span></div>
  );
}

/** 一行文章：左側是分類或日期，右側是標題。 */
function Line({ post, note }: { post: V9Card; note: string | null }) {
  return (
    <Link href={post.href as never} className="v9-line">
      <span className="v9-tag">{note}</span>
      <h3>{post.title}</h3>
    </Link>
  );
}

function Content({ block, priority }: Props<"content">) {
  return (
    <Section block={block}>
      <Head block={block} />
      <ul className="v9-lead">
        {block.lead.map((post, index) => (
          <li key={post.href}>
            <Link href={post.href as never} className="v9-post v9-zoom">
              <Cover post={post} priority={priority && index === 0} sizes={index === 0
                ? "(max-width: 640px) 100vw, (max-width: 1240px) 50vw, 582px"
                : "(max-width: 640px) 112px, (max-width: 1000px) 150px, 218px"} />
              <div>
                {post.category && <span className="v9-tag">{post.category}</span>}
                <h3>{post.title}</h3>
                {post.excerpt && <p className="v9-text">{post.excerpt}</p>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {block.latest.length > 0 && (
        <ul className="v9-lines" aria-label="最新文章">
          {block.latest.map((post) => <li key={post.href}><Line post={post} note={post.category} /></li>)}
        </ul>
      )}
    </Section>
  );
}

function Services({ block, priority }: Props<"services">) {
  const first = block.items.find(({ image }) => image);
  return (
    <Section block={block} tone="is-mist">
      <Head block={block} />
      <ul className="v9-services">
        {block.items.map(({ id, name, summary, href, image }) => (
          <li key={id}>
            <Link href={href as never} className={`v9-service v9-zoom ${image ? "" : "is-text"}`}>
              {image && <LayoutImage image={image} placement={`service:${id}`} priority={priority && id === first?.id} sizes="(max-width: 640px) 104px, (max-width: 1000px) 130px, 215px" />}
              <div>
                <h3>{name}</h3>
                <p className="v9-text">{summary}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** 圖片的來源順序（封面、內文第一張圖）在讀取時決定；都沒有時只呈現文字。 */
function Cases({ block, priority }: Props<"cases">) {
  const { href, title, excerpt, image, imageAlt, info } = block.item;
  return (
    <Section block={block}>
      <Head block={block} />
      <Link href={href as never} className={`v9-case ${image ? "is-pic" : ""}`}>
        <div>
          {info && <span className="v9-tag">{[info.industry?.name, info.brandName ?? ANONYMOUS_CASE_LABEL].filter(Boolean).join("｜")}</span>}
          <h3>{title}</h3>
          <p className="v9-text">{excerpt}</p>
          {info && info.metrics.length > 0 && (
            <ul className="v9-nums" aria-label="成果指標">
              {info.metrics.map(({ name, value }, index) => (
                // 短數值不拆成兩行（例如「4.41 萬」）；長的才允許換行
                <li key={index}><b className={value.length <= 8 ? "is-short" : undefined}>{value}</b><span>{name}</span></li>
              ))}
            </ul>
          )}
        </div>
        {image && <div className="v9-chart"><ContentImage src={image} alt={imageAlt} fill priority={priority} sizes="(max-width: 860px) 100vw, 624px" /></div>}
      </Link>
    </Section>
  );
}

function About({ block, priority }: Props<"about">) {
  const { eyebrow, title, description, links, image } = block;
  return (
    <Section block={block}>
      <div className={`v9-about ${image ? "is-pic" : ""}`}>
        {image && <LayoutImage image={image} sizes="(max-width: 640px) 100vw, 515px" priority={priority} />}
        <div>
          <Eyebrow text={eyebrow} />
          {title && <h2>{title}</h2>}
          {description && <p className="v9-text">{description}</p>}
          <Actions links={links} />
        </div>
      </div>
    </Section>
  );
}

function Life({ block, priority }: Props<"life">) {
  return (
    <Section block={block} tone="is-cream">
      <div className={`v9-life ${block.image ? "is-pic" : ""}`}>
        {block.image && <LayoutImage image={block.image} placement="life" sizes="(max-width: 640px) 100vw, 582px" priority={priority} />}
        <div>
          <Head block={block} />
          <ul className="v9-lines is-single">
            {block.posts.map((post) => <li key={post.href}><Line post={post} note={post.date} /></li>)}
          </ul>
        </div>
      </div>
    </Section>
  );
}

function render(block: V9Block, priority: boolean) {
  switch (block.key) {
    case "hero": return <Hero block={block} priority={priority} />;
    case "content": return <Content block={block} priority={priority} />;
    case "services": return <Services block={block} priority={priority} />;
    case "cases": return <Cases block={block} priority={priority} />;
    case "about": return <About block={block} priority={priority} />;
    case "life": return <Life block={block} priority={priority} />;
  }
}

/** V9 首頁；區塊的順序與內容由後台決定，這裡只呈現傳入的資料。第一屏只有第一個區塊，它的圖片優先載入。 */
export function V9Home({ siteName, blocks }: { siteName: string; blocks: V9Block[] }) {
  return (
    <div data-flush-bottom>
      {!blocks.some(({ key, title }) => key === "hero" && title) && <h1 className="sr-only">{siteName}</h1>}
      {blocks.map((block, index) => <Fragment key={block.key}>{render(block, index === 0)}</Fragment>)}
    </div>
  );
}
