import type { MobileImage } from "@/lib/media/image-widths";
import { ContentImage } from "./image-loader";

/** 沒有封面的文章以標題色塊代替；連結內已有標題，色塊不進輔助科技。 */
export function Cover({ post, sizes, priority }: { post: { title: string; image: string | null; imageAlt?: string; imageMobile?: MobileImage }; sizes: string; priority?: boolean }) {
  return post.image ? (
    <div className="v9-cover"><ContentImage src={post.image} alt={post.imageAlt ?? ""} mobile={post.imageMobile} fill sizes={sizes} priority={priority} /></div>
  ) : (
    <div className="v9-cover is-text" data-cover-text aria-hidden="true"><span>{post.title}</span></div>
  );
}

