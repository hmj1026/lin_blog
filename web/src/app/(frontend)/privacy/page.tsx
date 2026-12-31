import type { Metadata } from "next";
import Link from "next/link";
import { env } from "@/env";
import { emailProviderLabel } from "@/lib/email/provider";
import { readPublicSettings } from "@/lib/frontend/public-settings";
import { siteSettingsQueries } from "@/lib/server-queries";
import { siteDisplayName } from "@/lib/utils/site-display-name";
import { logger } from "@/lib/logger";
import { PRIVACY_NOTICE } from "@/content/privacy-notice";
import { CONTACT_CONSENT_VERSION, INQUIRY_RETENTION_DAYS } from "@/modules/inquiries/client";

export async function generateMetadata(): Promise<Metadata> {
  const siteName = siteDisplayName((await readPublicSettings())?.siteName);
  return {
    title: "隱私權說明",
    description: `${siteName} 對 Newsletter、合作聯絡、站內分析、Cookie 與安全紀錄的資料處理說明。`,
  };
}

// build 時不連資料庫，也不可把回退內容預先產生進映像（ADR-0008）
export const dynamic = "force-dynamic";

const SECTION_CLASS = "space-y-3 rounded-2xl border border-line bg-white p-5 shadow-card dark:bg-base-100 sm:p-7";

/** 無須登入即可閱讀的正體中文全站隱私說明。 */
export default async function PrivacyPage() {
  const siteName = siteDisplayName((await readPublicSettings())?.siteName);
  let retentionDays: number | null = null;
  try {
    retentionDays = (await siteSettingsQueries.getNewsletterSettings()).newsletterRetentionDays;
  } catch {
    logger.warn("newsletter.privacy_policy_unavailable", { code: "SETTINGS_UNAVAILABLE" });
  }
  const emailProvider = emailProviderLabel();
  const privacyEmail = env.NEWSLETTER_PRIVACY_EMAIL;
  const externalAnalytics = [
    env.NEXT_PUBLIC_GA_ID ? "Google Analytics" : null,
    env.NEXT_PUBLIC_GTM_ID ? "Google Tag Manager" : null,
    env.NEXT_PUBLIC_FB_PIXEL_ID ? "Meta Pixel" : null,
  ].filter((provider): provider is string => provider !== null);

  return (
    <article className="section-shell py-12 sm:py-20" aria-labelledby="privacy-title">
      <header className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-600">Privacy</p>
        <h1 id="privacy-title" className="mt-2 font-display text-4xl leading-tight text-primary sm:text-5xl sm:leading-none">
          隱私權說明
        </h1>
        <p className="mt-4 text-base leading-7 text-base-300 dark:text-base-600">
          {siteName} 說明本站在提供文章、Newsletter、合作聯絡、站內分析與管理功能時如何處理資料，以及你可以採取的選擇。
        </p>
        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-base-300 dark:text-base-600">
          <span>版本：{PRIVACY_NOTICE.version}</span>
          <span>生效日期：{PRIVACY_NOTICE.effectiveDate}</span>
          <span>Newsletter 同意聲明版本：{PRIVACY_NOTICE.newsletterConsentVersion}</span>
        </div>
      </header>

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <section className={`${SECTION_CLASS} lg:col-span-2`} aria-labelledby="newsletter-privacy">
          <h2 id="newsletter-privacy" className="font-display text-2xl text-primary">Newsletter</h2>
          <p className="leading-7 text-base-300 dark:text-base-600">
            申請時先收集 Email；只有你透過寄到該信箱的連結完成 Double Opt-in 確認後，才可選填姓名。本站也保存目前狀態、申請／確認／取消時間、同意版本，以及驗證連結所需的雜湊與非秘密中繼資料，用來證明同意並避免誤寄。申請時也記下訂閱表單位置（頁尾、文章頁或首頁區塊），只用來了解讀者從哪個版位訂閱；不含網址、來源頁或 IP，也不影響寄信資格。
          </p>
          <p className="leading-7 text-base-300 dark:text-base-600">
            寄信啟用後，{emailProvider} 是 Newsletter 確認信與管理信的交易 Email 處理者。目前尚未啟用或未設定寄信時，先收集 Email，日後才安排確認；未確認不會收到文章通知。{retentionDays === null ? "目前保存政策暫時無法讀取，申請前請重新整理確認表單說明。" : `延後確認的新申請目前最多保存 ${retentionDays} 天；`}一般線上申請維持 30 天。改版前的舊申請會保留到寄信功能啟用，並從啟用後起算 30 天；期間可透過聯絡方式要求刪除。每輪鎖定當時政策與絕對期限，重複提交及設定變更不延長期限；confirmation 工作首次可能被服務商接受後，另以 30 天為上限，與原期限取較早者；結果不明時以最早嘗試時間保守計算，並不代表已確認或已送達。已確認資料保存到取消為止。取消時會清除姓名，保留最少量的 Email、狀態與必要時間作為抑制紀錄，以防止誤寄。
          </p>
          <p className="leading-7 text-base-300 dark:text-base-600">
            取消訂閱不等於刪除個資。你可以透過本頁下方的聯絡方式要求永久刪除訂閱資料；管理者核對後刪除訂閱資料與相關寄送工作，原有的確認與管理連結隨即失效，且無法還原。資料庫備份中的副本依備份輪替週期清除。之後重新申請會視為新的申請，須再次確認。管理者也可能匯出訂閱者名單（Email、姓名、狀態、同意版本、訂閱表單位置與時間）供本站管理使用，匯出檔不在網站的自動清除範圍。
          </p>
          <p className="leading-7 text-base-300 dark:text-base-600">
            Newsletter 只提供 {siteName} 新文章摘要，最多每週一次；不含廣告、第三方推廣或資料販售，也不使用開信、點擊追蹤或追蹤像素。確認與管理通知屬必要的交易信，不計入上述頻率。
          </p>
          <Link
            href={"/newsletter/manage" as never}
            className="inline-flex min-h-11 items-center rounded-full border border-accent-600/30 px-5 py-2.5 font-semibold text-accent-600 transition hover:border-accent-600 hover:bg-accent-600 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2"
          >
            管理或取消 Newsletter
          </Link>
        </section>

        <section className={`${SECTION_CLASS} lg:col-span-2`} aria-labelledby="contact-privacy">
          <h2 id="contact-privacy" className="font-display text-2xl text-primary">合作聯絡</h2>
          <p className="leading-7 text-base-300 dark:text-base-600">
            透過合作聯絡表單送出時，本站收集稱呼、Email、邀約類型、內容、送出時間與同意聲明版本。依邀約類型另有選填欄位：接案為想詢問的服務、每月行銷預算；講課為講題方向、預計日期與人數；體驗為體驗類型、希望的合作形式。這些資料只用於處理與回覆這次合作聯絡。資料由本站管理者處理，管理者可能另外記下內部備註。送出時以 Google reCAPTCHA 防止自動送出；來源 IP 只用於限制送出頻率，不寫入資料庫。若啟用新聯絡通知，寄信服務 {emailProvider} 只會收到邀約類型、收件時間與後台連結，不含你的稱呼、Email、內容或選填欄位。
          </p>
          <p className="leading-7 text-base-300 dark:text-base-600">
            聯絡資料收件滿 {INQUIRY_RETENTION_DAYS} 天後永久清除，封存或刪除不會延長期限。資料庫備份中的副本依備份輪替週期清除；管理者為處理邀約而匯出或以 Email 往來的內容不在自動清除範圍。想查詢、更正或刪除資料，請使用本頁下方的隱私聯絡方式。合作聯絡的同意與 Newsletter 分開，送出聯絡不會訂閱電子報。聯絡同意聲明版本：{CONTACT_CONSENT_VERSION}。
          </p>
        </section>

        <section className={SECTION_CLASS} aria-labelledby="analytics-privacy">
          <h2 id="analytics-privacy" className="font-display text-2xl text-primary">站內分析</h2>
          <p className="leading-7 text-base-300 dark:text-base-600">
            本站使用第一方、本機資料庫的文章瀏覽分析，處理文章識別、時間、IP、瀏覽器與裝置資訊、來源頁、網址中的來源標記及語言，並以短期指紋避免重複計數。資料用於了解內容表現與維護服務；目前未設定自動清除期限，會依營運與安全必要性檢視保存。
          </p>
          <p className="leading-7 text-base-300 dark:text-base-600">
            {externalAnalytics.length > 0
              ? `此部署另啟用：${externalAnalytics.join("、")}；這些服務可能依各自政策處理瀏覽器、裝置與互動資訊。${env.NEXT_PUBLIC_GA_ID ? "送出合作聯絡或電子報申請後，只向 Google Analytics 記錄「已送出」，不含你填寫的任何內容。" : ""}`
              : "此部署目前未啟用額外的第三方分析整合。"}
          </p>
        </section>

        <section className={SECTION_CLASS} aria-labelledby="captcha-privacy">
          <h2 id="captcha-privacy" className="font-display text-2xl text-primary">Google reCAPTCHA</h2>
          <p className="leading-7 text-base-300 dark:text-base-600">
            Newsletter 公開申請與合作聯絡表單使用 Google reCAPTCHA 判斷是否為自動化請求；Google 可能依其政策處理網路、裝置及互動資訊。驗證 token 只用於當次伺服器驗證，本站不將它寫入 Subscriber 或聯絡紀錄。
          </p>
        </section>

        <section className={SECTION_CLASS} aria-labelledby="session-privacy">
          <h2 id="session-privacy" className="font-display text-2xl text-primary">Cookie 與登入工作階段</h2>
          <p className="leading-7 text-base-300 dark:text-base-600">
            一般閱讀不需要登入。管理者登入、權限驗證及草稿預覽會使用必要的 Cookie／工作階段資料，以維持登入狀態與保護非公開功能；停用必要 Cookie 可能使這些功能無法使用。
          </p>
        </section>

        <section className={SECTION_CLASS} aria-labelledby="security-privacy">
          <h2 id="security-privacy" className="font-display text-2xl text-primary">安全與稽核</h2>
          <p className="leading-7 text-base-300 dark:text-base-600">
            本站採用權限控管、輸入驗證、憑證雜湊與最小化日誌保護資料。高風險管理操作會保存已縮減、不含密碼、token 或完整內容的稽核摘要，保存期限為 365 天；法律義務或安全事件可能需要合理延長保存。
          </p>
        </section>

        <section className={`${SECTION_CLASS} lg:col-span-2`} aria-labelledby="choices-privacy">
          <h2 id="choices-privacy" className="font-display text-2xl text-primary">你的選擇與聯絡方式</h2>
          <p className="leading-7 text-base-300 dark:text-base-600">
            你可以不申請 Newsletter、使用管理連結取消訂閱，或調整瀏覽器的必要 Cookie 設定。若想詢問本說明、資料更正或特定資料處理情況，請聯絡隱私窗口；本站會依實際能力與適用要求回覆，不在此承諾尚未實作的通用自助刪除流程。
          </p>
          {privacyEmail ? (
            <p className="leading-7 text-base-300 dark:text-base-600">
              隱私聯絡信箱：{" "}
              <Link
                href={`mailto:${privacyEmail}`}
                className="font-semibold text-accent-600 underline decoration-accent-600/40 underline-offset-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2"
              >
                {privacyEmail}
              </Link>
            </p>
          ) : (
            <p className="leading-7 text-base-300 dark:text-base-600">
              隱私問題請透過站台現有聯絡入口提出：{" "}
              <Link href="/#footer-contact" className="font-semibold text-accent-600 underline underline-offset-4">聯絡本站</Link>
            </p>
          )}
        </section>

        <section className={`${SECTION_CLASS} lg:col-span-2`} aria-labelledby="changes-privacy">
          <h2 id="changes-privacy" className="font-display text-2xl text-primary">說明更新</h2>
          <p className="leading-7 text-base-300 dark:text-base-600">
            若 Newsletter 的用途、寄送範圍、資料接收者或保存政策有實質擴張，本站會更新共同的同意版本並要求既有訂閱者重新確認。僅修正文句、排版、連結或聯絡呈現時，會更新本頁 metadata，不會不必要地使既有同意失效。
          </p>
        </section>
      </div>
    </article>
  );
}
