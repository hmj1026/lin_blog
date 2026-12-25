import { PostListPage } from "@/components/admin/post-list-page";

type Props = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

export default function AdminPostsPage({ searchParams }: Props) {
  return <PostListPage kind="ARTICLE" searchParams={searchParams} />;
}
