import Link from "next/link";
import { FooterNewsletterSlot } from "@/components/footer-newsletter-slot";
import { Logo } from "@/components/logo";
import { NewsletterAcquisition } from "@/components/newsletter-acquisition";
import { SocialLinks } from "@/components/social-links";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { siteSettingsQueries } from "@/lib/server-queries";

/** 筆記風頁尾。輸出會進共用快取：讀取失敗直接拋錯；欄位留空就不顯示該項。 */
export async function NotebookFooter() {
  const settings = await siteSettingsQueries.getDefault();
  const siteName = siteDisplayName(settings?.siteName);
  const tagline = settings?.siteTagline?.trim();
  const email = settings?.contactEmail?.trim();
  const copyright = settings?.copyrightText?.trim();

  // 底色固定為深棕，文字一律套用深色模式的配色；訂閱表單是獨立卡片，跟隨訪客的模式
  return (
    <footer className="bg-[var(--notebook-brown)]">
      <h2 className="sr-only">網站資訊</h2>
      <div className="mx-auto grid w-full max-w-[1128px] gap-8 px-6 py-8 lg:grid-cols-2">
        <div id="footer-contact" className="dark space-y-4 text-sm text-primary">
          <div className="notebook-serif">
            <Logo brandLogo={settings?.brandLogo} siteName={siteName} />
          </div>
          {tagline && <p>{tagline}</p>}
          {email && <p><a href={`mailto:${email}`} className="break-all underline underline-offset-4">{email}</a></p>}
          <SocialLinks settings={settings} />
        </div>
        <FooterNewsletterSlot><NewsletterAcquisition compact placement="FOOTER" /></FooterNewsletterSlot>
      </div>
      <div className="dark">
        <div className="mx-auto w-full max-w-[1128px] px-6">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line py-4 text-xs text-base-300">
            <span suppressHydrationWarning>
              © {new Date().getFullYear()} {siteName}{copyright && `｜${copyright}`}
            </span>
            <Link href="/privacy" className="underline underline-offset-4">隱私權說明</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
