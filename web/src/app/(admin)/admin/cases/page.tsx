import { PostListPage } from "@/components/admin/post-list-page";

export const dynamic = "force-dynamic";

type Props = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

export default function AdminCasesPage({ searchParams }: Props) {
  return <PostListPage kind="CASE" searchParams={searchParams} />;
}
