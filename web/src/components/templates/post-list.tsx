import { BlogList } from "@/components/templates/blog-list";
import { LifeList } from "@/components/templates/life-list";
import { SearchList } from "@/components/templates/search-list";
import { TaxonomyList } from "@/components/templates/taxonomy-list";
import type { PostListProps } from "@/components/templates/types";

/** 共用的文章列表範本；依頁面交給對應的畫面。 */
export function PostListTemplate(props: PostListProps) {
  switch (props.kind) {
    case "blog":
      return <BlogList {...props} />;
    case "life":
      return <LifeList {...props} />;
    case "search":
      return <SearchList {...props} />;
    case "category":
      return (
        <TaxonomyList eyebrow="Category" title={props.name} description={<>「{props.name}」分類的所有文章。</>}
          emptyText="這個分類目前沒有文章。" posts={props.posts} />
      );
    case "tag":
      return (
        <TaxonomyList eyebrow="Tag" title={<>#{props.name}</>} description={<>標記「{props.name}」的所有文章。</>}
          emptyText="這個標籤目前沒有文章。" posts={props.posts} />
      );
    default: {
      // 新增頁面種類而沒有對應畫面時，型別檢查會在這裡失敗
      const unhandled: never = props;
      return unhandled;
    }
  }
}
