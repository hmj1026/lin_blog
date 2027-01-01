import { mobileFrame } from "@/components/mobile-frame";
import type { MobileImage } from "@/lib/media/image-widths";
import { ContentImage } from "./image-loader";

/** 沒有封面的文章以標題色塊代替；連結內已有標題，色塊不進輔助科技。 */
export function Cover({ post, sizes, priority, wide }: {
  post: { title: string; image: string | null; imageAlt?: string; imageMobile?: MobileImage };
  sizes: string;
  priority?: boolean;
  /** 圖框改用 16:9（手機版圖片在手機上用自己的比例）；預設是方形。 */
  wide?: boolean;
}) {
  return post.image ? (
    <div className={wide ? "v9-cover is-wide" : "v9-cover"} {...(wide ? mobileFrame(post.imageMobile) : {})}><ContentImage src={post.image} alt={post.imageAlt ?? ""} mobile={post.imageMobile} fill sizes={sizes} priority={priority} /></div>
  ) : (
    <div className="v9-cover is-text" data-cover-text aria-hidden="true"><span>{post.title}</span></div>
  );
}

