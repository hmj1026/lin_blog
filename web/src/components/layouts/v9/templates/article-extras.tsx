import Link from "next/link";
import { tagPath } from "@/lib/utils/url";
import { ShareButtons } from "./post-loader";

/** 文章與案例共用的分享與標籤。標籤頁只列文章，案例的標籤只顯示文字。 */
export function ArticleExtras({ title, shareUrl, tags, linked }: {
  title: string; shareUrl: string; tags: string[]; linked: boolean;
}) {
  return (
    <div className="v9-extras">
      <section>
        <h2>分享此文</h2>
        <ShareButtons url={shareUrl} title={title} />
      </section>
      {tags.length > 0 && (
        <section>
          <h2>標籤</h2>
          <div className="v9-filters">
            {tags.map((tag) => linked
              ? <Link key={tag} href={tagPath(tag)} className="v9-btn">#{tag}</Link>
              : <span key={tag} className="v9-tag">#{tag}</span>)}
          </div>
        </section>
      )}
    </div>
  );
}
