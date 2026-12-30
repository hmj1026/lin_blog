import Link from "next/link";
import { FooterNewsletterSlot } from "@/components/footer-newsletter-slot";
import { formatTaipeiYear } from "@/lib/format";
import { Logo } from "@/components/logo";
import { NewsletterAcquisition } from "@/components/newsletter-acquisition";
import { SocialLinks } from "@/components/social-links";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { siteSettingsQueries } from "@/lib/server-queries";
import { resolvePageSwitches, type Homepage } from "@/modules/site-appearance/client";

/** 編輯風頁尾。輸出會進共用快取：讀取失敗直接拋錯；欄位留空就不顯示該項。homepage 只由草稿預覽傳入。 */
export async function EditorialFooter({ homepage }: { homepage?: Homepage } = {}) {
  const settings = await siteSettingsQueries.getDefault();
  const { showFooterSocial, showFooterNewsletter } = resolvePageSwitches(settings, homepage);
  const siteName = siteDisplayName(settings?.siteName);
  const tagline = settings?.siteTagline?.trim();
  const email = settings?.contactEmail?.trim();
  const copyright = settings?.copyrightText?.trim();

  // 底色固定為深棕，文字一律套用深色模式的配色；訂閱表單是獨立卡片，跟隨訪客的模式
  return (
    <footer className="bg-[#46382f] dark:bg-[#2a211b]">
      <h2 className="sr-only">網站資訊</h2>
      <div className="section-shell grid gap-10 py-10 lg:grid-cols-2">
        <div id="footer-contact" className="dark space-y-5 text-primary">
          <Logo brandLogo={settings?.brandLogo} siteName={siteName} />
          {tagline && <p>{tagline}</p>}
          {email && <p><a href={`mailto:${email}`} className="break-all underline underline-offset-4">{email}</a></p>}
          {showFooterSocial && <SocialLinks settings={settings} />}
        </div>
        {showFooterNewsletter && <FooterNewsletterSlot><NewsletterAcquisition compact placement="FOOTER" /></FooterNewsletterSlot>}
      </div>
      <div className="dark">
        <div className="section-shell">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line py-5 text-sm text-base-300">
            <span suppressHydrationWarning>
              © {formatTaipeiYear(new Date())} {siteName}{copyright && `｜${copyright}`}
            </span>
            <Link href="/privacy" className="underline underline-offset-4">隱私權說明</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
