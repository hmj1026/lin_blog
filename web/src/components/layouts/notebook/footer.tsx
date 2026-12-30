import Link from "next/link";
import { Logo } from "@/components/logo";
import { formatTaipeiYear } from "@/lib/format";
import { SocialLinks } from "@/components/social-links";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { siteSettingsQueries } from "@/lib/server-queries";
import { resolvePageSwitches, type Homepage } from "@/modules/site-appearance/client";

/** 筆記風頁尾，不放訂閱表單（文章與案例內頁才有）。輸出會進共用快取：讀取失敗直接拋錯；欄位留空就不顯示該項。homepage 只由草稿預覽傳入。 */
export async function NotebookFooter({ homepage }: { homepage?: Homepage } = {}) {
  const settings = await siteSettingsQueries.getDefault();
  const siteName = siteDisplayName(settings?.siteName);
  const tagline = settings?.siteTagline?.trim();
  const email = settings?.contactEmail?.trim();
  const copyright = settings?.copyrightText?.trim();

  // 底色固定為深棕，文字一律套用深色模式的配色
  return (
    <footer className="dark bg-[var(--notebook-brown)]">
      <h2 className="sr-only">網站資訊</h2>
      <div id="footer-contact" className="mx-auto flex w-full max-w-[1128px] flex-wrap items-start justify-between gap-6 px-6 py-8 text-sm text-primary">
        <div className="min-w-0 space-y-4">
          <div className="notebook-serif">
            <Logo brandLogo={settings?.brandLogo} siteName={siteName} />
          </div>
          {tagline && <p>{tagline}</p>}
          {email && <p><a href={`mailto:${email}`} className="break-all underline underline-offset-4">{email}</a></p>}
        </div>
        {resolvePageSwitches(settings, homepage).showFooterSocial && <SocialLinks settings={settings} />}
      </div>
      <div className="mx-auto w-full max-w-[1128px] px-6">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line py-4 text-xs text-base-300">
          <span suppressHydrationWarning>
            © {formatTaipeiYear(new Date())} {siteName}{copyright && `｜${copyright}`}
          </span>
          <Link href="/privacy" className="underline underline-offset-4">隱私權說明</Link>
        </div>
      </div>
    </footer>
  );
}
