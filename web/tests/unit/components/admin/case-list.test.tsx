import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PostListClient } from "@/components/admin/post-list-client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

const post = {
  id: "c1", slug: "case-one", title: "案例一", type: "CASE" as const, status: "SCHEDULED", featured: false,
  allowRawHtml: false, showRawHtmlToc: false, updatedAt: "2026-01-01T00:00:00Z", publishedAt: null, deletedAt: null,
  categories: [], tags: [{ name: "社群策略" }], industry: "醫療服務", publishBlockedReason: "案例需要選擇產業才能發布",
};
const industries = [{ id: "i1", name: "醫療服務" }];

const renderList = () => render(<PostListClient kind="CASE" posts={[post]} industries={industries}
  filters={{ type: "CASE", industryId: "i1", status: "SCHEDULED", deleted: false, sort: "title-asc", page: 1, pageSize: 1 }}
  pagination={{ page: 1, pageSize: 1, total: 2, totalPages: 2 }} />);

describe("實戰案例列表", () => {
  it("可依狀態與產業篩選，分頁保留條件，編輯連到案例畫面", () => {
    renderList();

    expect(screen.getByRole("heading", { name: "實戰案例" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "產業" })).toHaveValue("i1");
    expect(screen.queryByRole("combobox", { name: "類型" })).toBeNull();
    expect(screen.getByRole("link", { name: "2" }).getAttribute("href")).toMatch(/^\/admin\/cases\?.*industry=i1/);
    expect(screen.getByRole("link", { name: "新增案例" })).toHaveAttribute("href", "/admin/cases/new");
    expect(screen.getByRole("link", { name: "編輯" })).toHaveAttribute("href", "/admin/cases/c1");
    const table = screen.getByRole("region", { name: "實戰案例資料表" });
    expect(within(table).getByText(/醫療服務/)).toBeVisible();
  });

  it("顯示排程沒有發布的原因", () => {
    renderList();

    expect(screen.getByText(/排程未發布：案例需要選擇產業/)).toBeVisible();
  });

  it("批次發布被擋下時指出哪一篇與原因", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: true, data: {
      count: 0, results: [{ id: "c1", ok: false, error: "blocked", reason: "案例需要選擇產業才能發布" }],
    } })));
    const user = userEvent.setup();
    renderList();

    await user.click(screen.getByRole("checkbox", { name: "選取文章「案例一」" }));
    await user.click(screen.getByRole("button", { name: "批次發佈" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("案例一：案例需要選擇產業");
  });

  it("產業與標籤以空格分隔，刪除確認用「案例」", async () => {
    const user = userEvent.setup();
    renderList();

    expect(screen.getByRole("cell", { name: "醫療服務 / 社群策略" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "刪除" }));
    expect(screen.getByRole("dialog", { name: "確認刪除案例" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(screen.getByRole("checkbox", { name: "選取文章「案例一」" }));
    await user.click(screen.getByRole("button", { name: "批次刪除" }));
    expect(screen.getByRole("dialog", { name: "確認批次刪除案例" })).toHaveTextContent("1 篇案例");
  });

  it("批次發布成功但含未公開品牌名稱時列出提醒", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: true, data: {
      count: 1, results: [{ id: "c1", ok: true, warning: "內容含未公開的品牌名稱（摘要）" }],
    } })));
    const user = userEvent.setup();
    renderList();

    await user.click(screen.getByRole("checkbox", { name: "選取文章「案例一」" }));
    await user.click(screen.getByRole("button", { name: "批次發佈" }));

    expect(await screen.findByText(/案例一：內容含未公開的品牌名稱（摘要）/)).toBeInTheDocument();
  });

  it("文章列表沒有類型與產業篩選，標題列不重複頁籤已有的入口", () => {
    render(<PostListClient posts={[]} />);

    expect(screen.queryByRole("combobox", { name: "類型" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "產業" })).toBeNull();
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["垃圾桶", "新增文章", "清除"]);
  });
});
