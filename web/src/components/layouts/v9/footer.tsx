import Link from "next/link";
import { FooterNewsletterSlot } from "@/components/footer-newsletter-slot";
import { CtaSlot } from "@/components/layouts/v9/cta-slot";
import { Actions, LayoutImage } from "@/components/layouts/v9/parts";
import { NewsletterAcquisition } from "@/components/newsletter-acquisition";
import { ThemeToggle } from "@/components/theme-toggle";
import { formatTaipeiYear } from "@/lib/format";
import { visibleSocialLinks } from "@/lib/frontend/social-links";
import { getV9Shell, type V9Cta } from "@/lib/server/storefront-v9";
import type { Homepage } from "@/modules/site-appearance/client";

/** 每頁底部的合作區塊；沒有圖片時是深綠底的文字版面。 */
function Cta({ cta: { eyebrow, title, description, links, image } }: { cta: V9Cta }) {
  return (
    <section aria-label={title} className={`v9-cta ${image ? "is-pic" : ""}`}>
      {image && <LayoutImage image={image} placement="cta" sizes="100vw" />}
      <div className="v9-copy">
        {eyebrow && <p className="v9-eyebrow">{eyebrow}</p>}
        <h2>{title}</h2>
        {description && <p className="v9-text">{description}</p>}
        <Actions links={links} />
      </div>
    </section>
  );
}

/** V9 頁尾與合作區塊。輸出會進共用快取：讀取失敗直接拋錯；欄位留空就不顯示該項。homepage 只由草稿預覽傳入。 */
export async function V9Footer({ homepage, hideCta }: { homepage?: Homepage; hideCta?: boolean } = {}) {
  const { settings, siteName, navItems, switches, cta } = await getV9Shell(homepage);
  const tagline = settings?.siteTagline?.trim();
  const email = settings?.contactEmail?.trim();
  const copyright = settings?.copyrightText?.trim();
  const socials = switches.showFooterSocial ? visibleSocialLinks(settings) : [];

  return (
    <>
      {!hideCta && cta && <CtaSlot><Cta cta={cta} /></CtaSlot>}
      <footer className="v9-footer">
        <h2 className="sr-only">網站資訊</h2>
        {/* 底色固定為深綠，文字與表單一律套用深色配色 */}
        <div className="v9-footer-in dark">
          <div className="v9-footer-cols">
            <div id="footer-contact">
              <strong>{siteName}</strong>
              {tagline && <p className="v9-text">{tagline}</p>}
              <nav aria-label="頁尾導覽" className="v9-links">
                {navItems.map(({ href, label }) => <Link key={href} href={href as never}>{label}</Link>)}
                <Link href="/privacy">隱私權說明</Link>
              </nav>
              {socials.length > 0 && (
                <div className="v9-links">
                  {socials.map(({ name, href }) => <a key={name} href={href} target="_blank" rel="noopener noreferrer">{name}</a>)}
                </div>
              )}
              {email && <div className="v9-links"><a href={`mailto:${email}`}>{email}</a></div>}
            </div>
            {switches.showFooterNewsletter && (
              <div className="v9-newsletter">
                <FooterNewsletterSlot><NewsletterAcquisition compact placement="FOOTER" /></FooterNewsletterSlot>
              </div>
            )}
          </div>
          <div className="v9-legal">
            <span suppressHydrationWarning>© {formatTaipeiYear(new Date())} {siteName}{copyright && `｜${copyright}`}</span>
            <div className="v9-theme">顯示模式<ThemeToggle /></div>
          </div>
        </div>
      </footer>
    </>
  );
}
