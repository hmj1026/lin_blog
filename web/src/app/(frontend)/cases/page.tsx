import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTemplate } from "@/components/templates";
import { CaseListTemplate } from "@/components/templates/case-list";
import { toFrontendPost } from "@/lib/frontend/post";
import { toTemplatePost } from "@/lib/frontend/template-post";
import { getPageImage } from "@/lib/server/page-image";
import { postsQueries, siteSettingsQueries } from "@/lib/server-queries";

// 讀取 searchParams → 每次請求動態渲染
export const dynamic = "force-dynamic";

const PAGE_SIZE = 10;
const MAX_PAGE = 10_000;
const MAX_FILTER_LENGTH = 80;

type CasesPageProps = { searchParams?: Promise<{ page?: string | string[]; industry?: string | string[] }> };

/** 只接受單一且長度合理的值；不存在的產業視為未篩選。 */
async function readCases(searchParams: CasesPageProps["searchParams"]) {
  const params = await searchParams;
  const settings = await siteSettingsQueries.getDefault();
  if (settings && settings.showCases === false) notFound();
  const requested = typeof params?.industry === "string" && params.industry.length <= MAX_FILTER_LENGTH ? params.industry : undefined;
  const page = Math.min(MAX_PAGE, Math.max(1, Math.trunc(Number(params?.page)) || 1));
  const industries = await postsQueries.listPublicIndustries();
  const active = industries.find(({ slug }) => slug === requested);
  const result = await postsQueries.listPublishedPostsPaginated({ page, pageSize: PAGE_SIZE, type: "CASE", industrySlug: active?.slug });
  return { settings, industries, active, ...result };
}

export async function generateMetadata({ searchParams }: CasesPageProps): Promise<Metadata> {
  const { active, pagination } = await readCases(searchParams);
  // 篩選頁指向 /cases，避免重複收錄
  const canonical = !active && pagination.page > 1 ? `/cases?page=${pagination.page}` : "/cases";
  return {
    title: "實戰案例",
    description: "從實際專案看策略、設計與執行過程，了解團隊如何解決問題。",
    alternates: { canonical },
    ...(pagination.total ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function CasesPage({ searchParams }: CasesPageProps) {
  const { settings, industries, active, data, pagination } = await readCases(searchParams);

  const cases = data.map((post) => ({ post: toTemplatePost(toFrontendPost(post, settings)), info: post.caseInfo ?? null }));
  const CaseList = await getTemplate("caseList", CaseListTemplate);
  return <CaseList cases={cases} industries={industries} activeSlug={active?.slug} pagination={pagination}
    headerImage={await getPageImage("cases-header")} />;
}
