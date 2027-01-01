import Link from "next/link";
import { Pagination } from "@/components/pagination";
import type { PostListProps } from "@/components/templates/types";
import { formatTaipeiDate } from "@/lib/format";
import { DEFAULT_COVER } from "@/lib/frontend/post";
import { computeTotalPages } from "@/lib/pagination-utils";
import { contentPath, lifePath } from "@/lib/utils/url";
import { Cover } from "../cover";
import { Filters } from "../filters";
import { PageHeader } from "../page-header";

type Listing = Exclude<PostListProps, { kind: "search" }>;

function controls(props: Listing) {
  if (props.kind === "blog") {
    const { activeCategory, unknownCategory, chips, categoryCount } = props;
    // 共用列表會把網址選中的空分類附在清單末端。
    return <Filters label="文章分類" items={[
      { name: "全部", href: "/blog", active: !activeCategory && !unknownCategory && !props.activeTag },
      ...chips.slice(0, categoryCount).map(({ id, slug, name }) => ({
        name, href: `/blog?category=${encodeURIComponent(slug)}`, active: id === activeCategory?.id,
      })),
    ]} />;
  }
  if (props.kind === "life") {
    const { categories, category, posts } = props;
    return <Filters label="生活分類" items={[
      { name: "全部", href: lifePath(), active: !category },
      ...categories.filter(({ slug }) => posts.length || slug !== category?.slug)
        .map(({ slug, name }) => ({ name, href: lifePath(slug), active: slug === category?.slug })),
    ]} />;
  }
  return <Link href="/blog" className="v9-more">返回部落格</Link>;
}

function header(props: PostListProps) {
  switch (props.kind) {
    case "blog": return <PageHeader title="文章" description="從工作中的問題開始找。" placement="blog-header" image={props.headerImage} />;
    case "life": return <PageHeader title={props.category?.name ?? props.title} />;
    case "category": return <PageHeader title={props.name} description={`「${props.name}」分類的所有文章。`} />;
    case "tag": return <PageHeader title={`#${props.name}`} description={`標記「${props.name}」的所有文章。`} />;
    case "search": return <PageHeader title={props.query ? `「${props.query}」` : "搜尋文章"}
      description={props.result.kind === "results" ? `共找到 ${props.result.total} 篇相關文章` : undefined} />;
  }
}

function listing(props: PostListProps) {
  if (props.kind === "search") {
    const { query, result } = props;
    if (result.kind === "error") return <p role="status">搜尋暫時無法使用，請稍後再試一次。</p>;
    if (result.kind === "empty-query") return <p>輸入關鍵字開始搜尋</p>;
    if (!result.items.length && result.total) return <p>此頁沒有更多結果　
      <Link className="v9-more" href={`/search?q=${encodeURIComponent(query)}&page=1`}>回到第一頁</Link></p>;
    return {
      posts: result.items.map(post => ({
        ...post, image: post.coverImage, imageMobile: post.coverImageMobile, imageAlt: post.coverImageAlt ?? "",
        date: post.publishedAt ? formatTaipeiDate(new Date(post.publishedAt)) : "",
      })),
      pager: <Pagination currentPage={result.page} totalPages={computeTotalPages(result.total, result.pageSize)}
        baseUrl="/search" queryParams={{ q: query }} />,
    };
  }
  return {
    posts: props.posts.map(post => ({ ...post, image: post.hero === DEFAULT_COVER ? null : post.hero, imageMobile: post.heroMobile, imageAlt: post.heroAlt })),
    pager: "pagination" in props && <Pagination currentPage={props.pagination.page} totalPages={props.pagination.totalPages}
      baseUrl={props.kind === "life" ? lifePath(props.category?.slug) : "/blog"}
      queryParams={props.kind === "blog" ? props.paginationQueryParams : undefined} />,
  };
}

export function V9PostList(props: PostListProps) {
  const result = listing(props);
  const query = props.kind === "search" ? props.query : "";
  return (
    <div data-flush-bottom>
      {header(props)}
      <div className="v9-section v9-list">
        <div className="v9-tools">
          <form action="/search" method="get" role="search">
            <label htmlFor="search-page-q" className="sr-only">搜尋關鍵字</label>
            <input id="search-page-q" key={query} type="search" name="q" defaultValue={query} placeholder="搜尋標題或主題" />
            <input type="submit" className="v9-btn is-main" value="搜尋" />
          </form>
          {props.kind !== "search" && controls(props)}
        </div>
        {!("posts" in result) ? result : result.posts.length ? (
          <>
            <ul className="v9-grid">
              {result.posts.map((post, index) => (
                <li key={post.slug}>
                  <Link className="v9-post" href={contentPath(post.slug, post.type)}>
                    {(post.image || post.type !== "CASE") && <Cover post={post} sizes="(max-width: 640px) 100vw, (max-width: 1240px) 33vw, 366px"
                      priority={index === 0 && !(props.kind === "blog" && props.headerImage?.image)}
                      wide={props.kind === "search" && post.type === "CASE"} />}
                    <span className="v9-tag">{[post.type === "CASE" && "實戰案例", post.category, post.date].filter(Boolean).join("　")}</span>
                    <h2>{post.title}</h2>
                    {post.excerpt && <p className="v9-text">{post.excerpt}</p>}
                  </Link>
                </li>
              ))}
            </ul>
            {result.pager}
          </>
        ) : (
          <p>沒有符合的文章，換個關鍵字或分類試試。　
            <Link className="v9-more" href={props.kind === "life" ? lifePath() : "/blog"}>清除篩選</Link>
          </p>
        )}
      </div>
    </div>
  );
}
