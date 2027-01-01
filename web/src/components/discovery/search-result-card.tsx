import { ContentImage } from "@/components/content-image";
import { mobileFrame } from "@/components/mobile-frame";
import Link from "next/link";
import { formatTaipeiDate } from "@/lib/format";
import { coverAltText, DEFAULT_COVER } from "@/lib/frontend/post";
import { Badge } from "@/components/ui/badge";
import type { DiscoveryPostSummary } from "./types";
import { contentPath } from "@/lib/utils/url";

type SearchResultCardProps = {
  post: DiscoveryPostSummary;
};

/**
 * 站內搜尋結果卡片。
 *
 * 只消費公開安全的 {@link DiscoveryPostSummary}（不含作者、標籤、內文等欄位），
 * 符合 public-post-discovery 規格「搜尋結果只包含公開展示需要的安全欄位」的要求。
 * 為純導覽 Link（伺服器元件），不做客戶端互動，案例使用橫式圖框，文章使用正方形圖框。
 */
export function SearchResultCard({ post }: SearchResultCardProps) {
  // 案例沒有任何圖片時只顯示文字；文章沒有封面時顯示預設圖
  const hero = post.coverImage ?? (post.type === "CASE" ? null : DEFAULT_COVER);

  return (
    <Link
      href={contentPath(post.slug, post.type)}
      className="group flex flex-col rounded-2xl border border-line bg-white p-5 shadow-card transition hover:-translate-y-1 hover:shadow-soft dark:bg-base-100 dark:border-base-200"
    >
      {hero ? <div {...mobileFrame(post.coverImageMobile)} className={`relative ${post.type === "CASE" ? "aspect-video" : "aspect-square"} overflow-hidden rounded-xl bg-base-50 dark:bg-base-200`}>
        <ContentImage
          src={hero}
          mobile={post.coverImageMobile}
          alt={coverAltText(post) || post.title}
          fill
          className="object-contain transition duration-500 group-hover:scale-105"
          sizes="(max-width: 768px) 100vw, 50vw"
        />
      </div> : null}

      <div className="flex flex-1 flex-col space-y-3 pt-4">
        <div className="flex items-center gap-2 text-xs text-base-300 dark:text-base-500">
          {post.type === "CASE" && <Badge>實戰案例</Badge>}
          {post.category && <Badge variant="accent">{post.category}</Badge>}
          {post.publishedAt && <span>{formatTaipeiDate(new Date(post.publishedAt))}</span>}
        </div>

        <h3 className="font-display text-xl leading-snug text-primary transition group-hover:text-accent-600 dark:text-white dark:group-hover:text-accent">
          {post.title}
        </h3>

        <p className="line-clamp-2 text-sm text-base-300 dark:text-base-500">{post.excerpt}</p>
      </div>
    </Link>
  );
}
