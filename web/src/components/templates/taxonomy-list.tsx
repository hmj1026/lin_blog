import type { ReactNode } from "react";
import Link from "next/link";
import { PostCard } from "@/components/post-card";
import type { TemplatePost } from "@/lib/frontend/template-post";

/** 分類頁與標籤頁的資料。 */
export type TaxonomyListProps = { name: string; posts: TemplatePost[] };

type Props = {
  eyebrow: string;
  title: ReactNode;
  description: ReactNode;
  emptyText: string;
  posts: TemplatePost[];
};

export function TaxonomyList({ eyebrow, title, description, emptyText, posts }: Props) {
  return (
    <div className="space-y-12">
      <section className="section-shell space-y-3 pt-10">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent-600">{eyebrow}</p>
        <h1 className="font-display text-4xl text-primary">{title}</h1>
        <p className="text-base text-base-300 dark:text-base-600">{description}</p>
        <Link href="/blog" className="text-sm font-semibold text-accent-600 hover:text-accent-500">
          返回部落格
        </Link>
      </section>

      <section className="section-shell space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          {posts.map((post) => (
            <PostCard key={post.slug} post={post} />
          ))}
        </div>
        {posts.length === 0 && (
          <p className="rounded-2xl border border-line bg-white p-6 text-center text-base text-base-300 dark:bg-base-100 dark:text-base-600">
            {emptyText}
          </p>
        )}
      </section>
    </div>
  );
}
