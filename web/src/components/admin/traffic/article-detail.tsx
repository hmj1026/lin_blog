import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { buttonStyles } from "@/components/ui/button-styles";
import { contentPath, getSiteUrl, shareUrl } from "@/lib/utils/url";
import { ADVICE_DAYS, type analyzeArticle, type ArticleAdvice, type ReportDays } from "@/modules/traffic-reports/client";
import type { PostType } from "@/modules/posts";
import { BarRow } from "./bar-row";
import { SearchTerms } from "./search-terms";
import { ShareLinks } from "./share-links";
import { channelLabel, formatCount, formatDuration, formatPercent } from "./traffic-format";

const PLATFORMS = [
  { name: "Facebook", platform: "facebook" },
  { name: "Instagram", platform: "instagram" },
  { name: "Threads", platform: "threads" },
  { name: "LINE", platform: "line" },
];

export type TrafficArticle = { id: string; type: PostType; slug: string; title: string; formerSlugs: string[] };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 font-semibold text-primary">{title}</h2>
      {children}
    </section>
  );
}

function AdviceText({ advice }: { advice: ArticleAdvice }) {
  if (advice.status === "insufficient") return <p className="text-sm text-base-300">近 {ADVICE_DAYS} 天的資料還不夠，先不判斷。</p>;
  if (advice.status === "fine") return <p className="text-sm text-primary">目前沒有明顯需要優先調整的地方。</p>;
  return (
    <>
      <p className="font-semibold text-brand">{advice.suggestion}</p>
      <p className="text-sm text-base-300">近 {ADVICE_DAYS} 天：{advice.reason}</p>
    </>
  );
}

type ArticleDetailProps = {
  article: TrafficArticle;
  analysis: ReturnType<typeof analyzeArticle> | null;
  editHref?: string;
  days: ReportDays;
  /** 讀不到近 28 天的資料時沒有建議。 */
  advice?: ArticleAdvice;
  /** 具備 analytics:view_sensitive 才提供。 */
  auditHref?: string;
};

export function ArticleDetail({ article, analysis, days, advice, auditHref, editHref }: ArticleDetailProps) {
  const path = contentPath(article.slug, article.type);
  const facts = [
    ["進站次數", analysis ? formatCount(analysis.total.sessions) : "無法讀取"],
    ["互動率", analysis ? formatPercent(analysis.total.engagementRate) : "無法讀取"],
    ["平均互動時間", analysis ? formatDuration(analysis.total.averageSeconds) : "無法讀取"],
  ];
  const sources = analysis?.sources ?? [];
  const max = sources[0]?.sessions ?? 0;

  return (
    <>
      <div>
        <p className="text-sm text-base-300">近 {days} 天，全部管道</p>
        <dl className="mt-3 grid grid-cols-3 gap-3 border-y border-line py-3">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-base-300">{label}</dt>
              <dd className="mt-1 text-lg font-semibold text-primary">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {advice ? <Section title="建議"><AdviceText advice={advice} /></Section> : null}
      <Section title="讀者從哪裡來">
        {!analysis ? <p className="text-sm text-base-300">無法讀取 Google Analytics（GA4）資料。</p> : sources.length === 0 ? <p className="text-sm text-base-300">這段期間沒有讀者從這篇文章進站。</p> : (
          <ul className="space-y-3">
            {sources.map((source) => (
              <li key={`${source.channel}/${source.name}`}>
                <BarRow label={source.name} note={channelLabel(source.channel)} title={source.details.join("、")} value={source.sessions} max={max} total={analysis.total.sessions} />
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Google 搜尋字詞">
        <Suspense fallback={<p role="status" className="text-sm text-base-300">正在讀取 Search Console…</p>}>
          <SearchTerms url={`${getSiteUrl()}${path}`} days={days} />
        </Suspense>
        {article.formerSlugs.length > 0 ? <p className="mt-1 text-xs text-base-300">這篇文章改過網址，搜尋資料只含目前的網址。</p> : null}
      </Section>
      <Section title="複製分享連結">
        <p className="mb-2 text-sm text-base-300">連結會自動加上來源標記，之後就能分清是哪個平台帶來的</p>
        <ShareLinks links={PLATFORMS.map(({ name, platform }) => ({ name, url: shareUrl({ path, slug: article.slug, platform }) }))} />
      </Section>
      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        <a href={path} target="_blank" rel="noreferrer" className={buttonStyles({ variant: "outline", size: "sm" })}>查看文章 <span aria-hidden="true">↗</span></a>
        {editHref ? <Link href={editHref as never} className={buttonStyles({ variant: "primary", size: "sm" })}>編輯這篇文章</Link> : null}
        {auditHref ? <Link href={auditHref as never} className={buttonStyles({ variant: "secondary", size: "sm" })}>訪客瀏覽明細</Link> : null}
      </div>
    </>
  );
}
