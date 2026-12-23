import { NewsletterForm } from "@/components/newsletter-form";
import { logger } from "@/lib/logger";
import { newsletterQueries, siteSettingsQueries } from "@/lib/server-queries";
import { siteDisplayName } from "@/lib/utils/site-display-name";

type NewsletterAcquisitionProps = {
  /** 使用適合文章側欄的緊湊版型。 */
  compact?: boolean;
  /** 非空時以具名 region 包住表單，供首頁等獨立 placement 使用。 */
  className?: string;
};

/**
 * 全站 Newsletter 招募入口的唯一 server boundary。
 *
 * 全域開關關閉時完全不輸出；開啟但必要設定缺漏或讀取失敗時保留入口並
 * fail closed，交由共用表單顯示 unavailable 狀態。
 */
export async function NewsletterAcquisition({
  compact = false,
  className,
}: NewsletterAcquisitionProps) {
  let state: Awaited<ReturnType<typeof newsletterQueries.getAcquisitionState>>["state"] = "unavailable";
  let retentionDays: number | undefined;
  let siteName = siteDisplayName();
  try {
    const [acquisition, settings] = await Promise.all([newsletterQueries.getAcquisitionState(), siteSettingsQueries.getDefault()]);
    ({ state, retentionDays } = acquisition);
    siteName = siteDisplayName(settings?.siteName);
  } catch {
    logger.error("newsletter.acquisition_state_failed", { code: "QUERY_FAILED" });
  }

  if (state === "hidden") return null;

  const form = <NewsletterForm siteName={siteName} compact={compact} available={state === "available" || state === "deferred"} deferred={state === "deferred"} retentionDays={retentionDays} />;
  return className ? (
    <section className={className} aria-label="Newsletter 訂閱">
      {form}
    </section>
  ) : (
    form
  );
}
