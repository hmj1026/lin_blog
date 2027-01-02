import { render, screen, within } from "@testing-library/react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AllArticlesView } from "@/components/admin/traffic/all-articles-view";
import { ArticleDetail } from "@/components/admin/traffic/article-detail";
import { postsQueries, trafficReportQueries } from "@/lib/server-queries";
import { ARTICLE_TODO_LABELS, DEFAULT_ADVICE_RULES } from "@/modules/traffic-reports/client";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/admin/traffic/search-terms", () => ({ SearchTerms: () => null }));
vi.mock("@/lib/server-queries", () => ({ postsQueries: { listPublishedForAnalysis: vi.fn() }, trafficReportQueries: { getSessions: vi.fn(), getSearchPages: vi.fn(), getAdviceRules: vi.fn() } }));
const article = { id: "p1", type: "ARTICLE" as const, slug: "sample", title: "測試文章", formerSlugs: [], coverImage: null, caseCoverImage: null, seoDescription: null, publishedAt: new Date("2025-01-01"), updatedAt: new Date("2025-01-01"), categories: [] };
const period = { startDate: "2026-12-01", endDate: "2026-12-28", previousStartDate: "2026-11-03", previousEndDate: "2026-11-30" };
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30") });
  vi.mocked(postsQueries.listPublishedForAnalysis).mockResolvedValue([article]);
  vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ status: "ok", rows: [], period, fetchedAt: new Date() });
  vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ status: "ok", rows: [], period, fetchedAt: new Date() });
  vi.mocked(trafficReportQueries.getAdviceRules).mockResolvedValue(DEFAULT_ADVICE_RULES);
});
afterAll(() => vi.useRealTimers());
describe("全部文章分析", () => {
  it("顯示彙總、分組、待處理清單、總表與匯出", async () => {
    render(await AllArticlesView({ params: {}, canAudit: false, canEditPosts: false }));
    expect(screen.getByText("彙總")).toBeInTheDocument();
    expect(screen.getByText("依內容類型比較")).toBeInTheDocument();
    expect(screen.getByText("依分類比較")).toBeInTheDocument();
    for (const label of Object.values(ARTICLE_TODO_LABELS)) expect(screen.getByRole("link", { name: new RegExp(label) })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "全部文章總表" })).toHaveTextContent("測試文章");
    expect(screen.getByRole("link", { name: "匯出 CSV" }).getAttribute("href")).toMatch(/^\/api\/admin\/analytics\/articles\/export\?/);
  });
  it("讀取失敗時仍顯示內容狀態與無法讀取", async () => {
    vi.mocked(trafficReportQueries.getSessions).mockResolvedValue({ status: "failed", code: "UNAVAILABLE" });
    vi.mocked(trafficReportQueries.getSearchPages).mockResolvedValue({ status: "failed", code: "UNAVAILABLE" });
    render(await AllArticlesView({ params: {}, canAudit: false, canEditPosts: false }));
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(screen.getByText(/以下內容狀態照常顯示/)).toBeInTheDocument();
    const row = within(screen.getByRole("region", { name: "全部文章總表" })).getByText("測試文章").closest("tr")!;
    expect(row).toHaveTextContent("缺封面、缺搜尋描述、超過 180 天未更新");
    expect(row).toHaveTextContent("無法讀取");
    expect(within(row).queryByText("0")).not.toBeInTheDocument();
  });
  it("依編輯連結決定是否顯示操作", () => {
    const { rerender } = render(<ArticleDetail article={article} analysis={null} days={28} />);
    expect(screen.queryByRole("link", { name: "編輯這篇文章" })).not.toBeInTheDocument();
    rerender(<ArticleDetail article={article} analysis={null} days={28} editHref="/admin/posts/p1" />);
    expect(screen.getByRole("link", { name: "編輯這篇文章" })).toHaveAttribute("href", "/admin/posts/p1");
  });
});
