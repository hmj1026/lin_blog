import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PostListClient } from "@/components/admin/post-list-client";

// Mocks
const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: refreshMock,
    push: vi.fn(),
  }),
}));

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const mockPosts = [
  {
    id: "1",
    slug: "post-one",
    title: "Post One",
    status: "PUBLISHED",
    featured: true,
    updatedAt: "2023-01-01T10:00:00Z",
    publishedAt: "2023-01-01T09:00:00Z",
    categories: [{ name: "Tech" }],
    tags: [{ name: "React" }],
  },
  {
    id: "2",
    slug: "post-two",
    title: "Post Two",
    status: "DRAFT",
    featured: false,
    updatedAt: "2023-01-02T10:00:00Z",
    publishedAt: null,
    categories: [],
    tags: [],
  },
].map(post => ({ ...post, type: "ARTICLE" as const, deletedAt: null, allowRawHtml: false, showRawHtmlToc: false }));

describe("PostListClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
  });

  it("案例篩選保留在分頁網址，列表可直接檢視案例", () => {
    render(<PostListClient
      kind="CASE"
      posts={[{ ...mockPosts[0], type: "CASE", deletedAt: null, allowRawHtml: false, showRawHtmlToc: false }]}
      filters={{ type: "CASE", deleted: false, sort: "title-asc", page: 1, pageSize: 1 }}
      pagination={{ page: 1, pageSize: 1, total: 2, totalPages: 2 }}
    />);
    expect(screen.getByRole("link", { name: "2" }).getAttribute("href")).toContain("/admin/cases?");
    expect(screen.getByRole("link", { name: /檢視/ })).toHaveAttribute("href", "/cases/post-one");
  });

  it("標示有未發布變更的文章並可篩選，分頁保留條件", () => {
    render(<PostListClient
      posts={[{ ...mockPosts[0]!, hasPendingChanges: true }, mockPosts[1]!]}
      filters={{ deleted: false, pending: true, sort: "updated-desc", page: 1, pageSize: 1 }}
      pagination={{ page: 1, pageSize: 1, total: 2, totalPages: 2 }}
    />);
    expect(within(screen.getByRole("row", { name: /Post One/ })).getByText("有未發布的變更")).toBeVisible();
    expect(within(screen.getByRole("row", { name: /Post Two/ })).queryByText("有未發布的變更")).not.toBeInTheDocument();
    expect(screen.getByLabelText("未發布的變更")).toHaveValue("true");
    expect(screen.getByRole("link", { name: "2" }).getAttribute("href")).toContain("pending=true");
  });

  it("垃圾桶顯示刪除時間（台北時間），一般列表顯示更新時間", () => {
    const post = { ...mockPosts[0]!, deletedAt: "2023-03-01T18:00:00Z" };
    const { rerender } = render(<PostListClient posts={[post]} filters={{ deleted: true, sort: "updated-desc", page: 1, pageSize: 20 }} />);
    const row = () => screen.getByRole("row", { name: /Post One/ });
    expect(row()).toHaveTextContent(/刪除 2023-03-02 02:00/);
    expect(row()).not.toHaveTextContent("更新 ");
    rerender(<PostListClient posts={[mockPosts[0]!]} />);
    expect(row()).toHaveTextContent(/更新 2023-01-01 18:00/);
  });

  it("分類篩選提供未分類，分頁與網址保留條件", () => {
    render(<PostListClient
      posts={mockPosts}
      filters={{ status: "PUBLISHED", categoryId: "none", deleted: false, sort: "updated-desc", page: 1, pageSize: 2 }}
      pagination={{ page: 1, pageSize: 2, total: 4, totalPages: 2 }}
    />);

    expect(screen.getByRole("combobox", { name: "分類" })).toHaveValue("none");
    expect(screen.getByRole("option", { name: "未分類" })).toBeInTheDocument();
    const next = screen.getByRole("link", { name: "2" }).getAttribute("href");
    expect(next).toContain("category=none");
    expect(next).toContain("status=PUBLISHED");
  });

  it("文章列表表格放在可鍵盤捲動的具名區域", () => {
    render(<PostListClient posts={mockPosts} />);
    const region = screen.getByRole("region", { name: "文章列表資料表" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it("renders posts", () => {
    render(<PostListClient posts={mockPosts} />);
    expect(screen.getByText("Post One")).toBeInTheDocument();
    expect(screen.getByText("Post Two")).toBeInTheDocument();
    expect(screen.getAllByText("已發佈").length).toBeGreaterThan(0);
    expect(screen.getAllByText("草稿").length).toBeGreaterThan(0);
  });

  it("displays published date for published posts and '未發布' for drafts", () => {
    render(<PostListClient posts={mockPosts} />);
    // 已發布文章應顯示發布時間
    expect(screen.getByText("時間")).toBeInTheDocument(); // 欄位標題
    // 發布和更新時間都會顯示日期，用 getAllByText 匹配
    // 避免時區差異問題 (CI 使用 UTC，本地可能用 UTC+8)
    const dateElements = screen.getAllByText(/2023-01-0[12] \d{2}:00:\d{2}/);
    expect(dateElements.length).toBeGreaterThan(0);
    // 草稿文章應顯示「未發布」
    expect(screen.getByText("未發布")).toBeInTheDocument();
  });

  it("uses a GET form so search and filters remain URL-driven", async () => {
    render(<PostListClient posts={mockPosts} />);

    const searchInput = screen.getByRole("searchbox", { name: "搜尋文章" });
    await userEvent.type(searchInput, "One");
    expect(searchInput).toHaveAttribute("name", "q");
    expect(screen.getByRole("form", { name: "文章篩選" })).toHaveAttribute("method", "get");
    expect(screen.getByText("Post One")).toBeInTheDocument();
    expect(screen.getByText("Post Two")).toBeInTheDocument();
  });

  it("offers category, tag, featured and sort filters", () => {
    render(
      <PostListClient
        posts={mockPosts}
        categories={[{ id: "category-1", name: "產品" }]}
        tags={[{ id: "tag-1", name: "UX" }]}
      />
    );

    expect(screen.getByRole("combobox", { name: "分類" })).toHaveAttribute("name", "category");
    expect(screen.getByRole("combobox", { name: "標籤" })).toHaveAttribute("name", "tag");
    expect(screen.getByRole("combobox", { name: "精選" })).toHaveAttribute("name", "featured");
    expect(screen.getByRole("combobox", { name: "排序" })).toHaveAttribute("name", "sort");
  });

  it("handles selection", async () => {
    render(<PostListClient posts={mockPosts} />);

    // Select all
    // First checkbox in thead
    const selectAllCheckbox = screen.getAllByRole("checkbox")[0];
    await userEvent.click(selectAllCheckbox);

    // Verify both row checkboxes checked
    const checkboxes = screen.getAllByRole("checkbox"); // 3 checkboxes total
    expect(checkboxes[1]).toBeChecked(); // Row 1
    expect(checkboxes[2]).toBeChecked(); // Row 2
    
    expect(screen.getByText("已選取 2 篇文章")).toBeInTheDocument();

    // Deselect one
    await userEvent.click(checkboxes[1]);
    expect(screen.getByText("已選取 1 篇文章")).toBeInTheDocument();
  });

  it("clears selection when the URL-driven result set changes", async () => {
    const { rerender } = render(<PostListClient posts={mockPosts} selectionKey="page-1" />);
    await userEvent.click(screen.getAllByRole("checkbox")[1]);
    expect(screen.getByText("已選取 1 篇文章")).toBeInTheDocument();

    rerender(<PostListClient posts={mockPosts} selectionKey="page-2" />);

    expect(screen.queryByText("已選取 1 篇文章")).not.toBeInTheDocument();
  });

  it("handles batch actions (publish)", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });

    render(<PostListClient posts={mockPosts} />);

    // Select Post Two
    const checkboxes = screen.getAllByRole("checkbox");
    await userEvent.click(checkboxes[2]); // Post Two

    // Click Publish
    const publishBtn = screen.getByText("批次發佈");
    await userEvent.click(publishBtn);

    expect(fetchMock).toHaveBeenCalledWith("/api/posts/batch", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining('"action":"publish"'),
    }));
    // body should contain postIds: ["2"]
    expect(fetchMock).toHaveBeenCalledWith("/api/posts/batch", expect.objectContaining({
       body: expect.stringContaining('"postIds":["2"]')
    }));

    await waitFor(() => {
        expect(refreshMock).toHaveBeenCalled();
    });
  });

  it("handles batch delete with confirmation", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });

    render(<PostListClient posts={mockPosts} />);

    // Select Post One
    const checkboxes = screen.getAllByRole("checkbox");
    await userEvent.click(checkboxes[1]);

    // Click Delete
    const deleteBtn = screen.getByText("批次刪除");
    await userEvent.click(deleteBtn);

    expect(fetchMock).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "確認批次刪除文章" });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText(/1 篇文章/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "確認刪除" }));

    expect(fetchMock).toHaveBeenCalledWith("/api/posts/batch", expect.objectContaining({
      body: expect.stringContaining('"action":"delete"')
    }));
  });

  it("刪除單篇文章失敗時關閉確認對話框並顯示錯誤，不遮住回饋訊息", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ success: false, message: "刪除失敗，請稍後再試" }),
    });

    render(<PostListClient posts={mockPosts} />);

    const deleteButtons = screen.getAllByRole("button", { name: "刪除" });
    await userEvent.click(deleteButtons[0]);
    await userEvent.click(await screen.findByRole("button", { name: "移至垃圾桶" }));

    expect(await screen.findByText("刪除失敗，請稍後再試")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "確認刪除文章" })).not.toBeInTheDocument();
  });

  it("shows batch action errors in an accessible alert", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ success: false, message: "批次操作被拒絕" }),
    });

    render(<PostListClient posts={mockPosts} />);

    await userEvent.click(screen.getAllByRole("checkbox")[1]);
    await userEvent.click(screen.getByText("批次發佈"));

    expect(await screen.findByRole("alert")).toHaveTextContent("批次操作被拒絕");
  });

  it("keeps failed batch items selected and reports the partial result", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: { message: "已發佈 1 篇文章", count: 1, results: [{ id: "1", ok: true }, { id: "2", ok: false }] },
      }),
    });
    render(<PostListClient posts={mockPosts} />);

    await userEvent.click(screen.getByRole("checkbox", { name: "選取本頁全部文章" }));
    await userEvent.click(screen.getByText("批次發佈"));

    expect(await screen.findByText("成功 1 篇，失敗 1 篇；失敗項目仍保持選取。")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "選取文章「Post One」" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "選取文章「Post Two」" })).toBeChecked();
  });

  it("treats already-in-target-state items as skipped, not failed (C2)", async () => {
    // 批次發佈：Post One 已是 PUBLISHED → 回傳 not-applicable（未變更/略過）；
    // Post Two 為 DRAFT → ok:true（成功發佈）。not-applicable 不得計入失敗桶，
    // 成功項與略過項皆不得殘留勾選。
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          message: "已發佈 1 篇文章",
          count: 1,
          results: [
            { id: "1", ok: false, error: "not-applicable" },
            { id: "2", ok: true },
          ],
        },
      }),
    });
    render(<PostListClient posts={mockPosts} />);

    await userEvent.click(screen.getByRole("checkbox", { name: "選取文章「Post One」" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "選取文章「Post Two」" }));
    await userEvent.click(screen.getByText("批次發佈"));

    // 略過項併入「略過」文案，不出現「失敗」；
    expect(await screen.findByText("成功 1 篇，略過 1 篇。")).toBeInTheDocument();
    // 略過項（not-applicable）不算失敗、不殘留勾選；
    expect(screen.getByRole("checkbox", { name: "選取文章「Post One」" })).not.toBeChecked();
    // 成功項不殘留勾選。
    expect(screen.getByRole("checkbox", { name: "選取文章「Post Two」" })).not.toBeChecked();
  });

  it("labels the select-all checkbox with current-page scope (C8)", () => {
    // 表頭全選僅作用於本頁（toggleAll 只選 posts），accessible name 需描述「本頁」範圍，
    // 不得宣稱涵蓋目前篩選的全部結果。
    render(<PostListClient posts={mockPosts} />);
    const selectAll = screen.getAllByRole("checkbox")[0];
    expect(selectAll).toHaveAccessibleName(/本頁/);
  });

  it("restores a post from the trash view", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    render(
      <PostListClient
        posts={[{ ...mockPosts[0], deletedAt: "2026-01-01T00:00:00.000Z" }]}
        filters={{ deleted: true, sort: "updated-desc", page: 1, pageSize: 20 }}
      />
    );

    await userEvent.click(screen.getByRole("button", { name: "復原" }));

    expect(fetchMock).toHaveBeenCalledWith("/api/posts/1", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ restore: true }),
    }));
  });

  it("hides the featured toggle in the trash view", () => {
    // 軟刪除文章的 PATCH 會因 getPostById 回傳 null 而 404，垃圾桶不應提供精選操作。
    render(
      <PostListClient
        posts={[{ ...mockPosts[0], deletedAt: "2026-01-01T00:00:00.000Z" }]}
        filters={{ deleted: true, sort: "updated-desc", page: 1, pageSize: 20 }}
      />
    );

    expect(screen.queryByRole("link", { name: "Post One" })).not.toBeInTheDocument();
    expect(screen.getByTitle("Post One")).toHaveClass("line-clamp-2");
    expect(screen.getByRole("button", { name: "復原" })).toHaveClass("border-base-300");
    expect(screen.queryByRole("button", { name: /精選「Post One」/ })).not.toBeInTheDocument();
  });

  it("toggles featured status", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });

    render(<PostListClient posts={mockPosts} />);

    // Post One is featured (btn text ★, title "取消精選")
    // Use title to find button
    const starBtn = screen.getByRole("button", { name: "取消精選「Post One」" });
    await userEvent.click(starBtn);

    expect(fetchMock).toHaveBeenCalledWith("/api/posts/1", expect.objectContaining({
        method: "PATCH",
        body: expect.stringContaining('"featured":false')
    }));
  });

  it("renders preview button for each post", () => {
    render(<PostListClient posts={mockPosts} />);

    // Each post should have a preview button
    const previewButtons = screen.getAllByText("預覽");
    expect(previewButtons).toHaveLength(mockPosts.length);
  });

  it("opens preview in new tab with correct URL", async () => {
    const openMock = vi.fn();
    vi.stubGlobal("open", openMock);

    render(<PostListClient posts={mockPosts} />);

    const previewButtons = screen.getAllByText("預覽");
    await userEvent.click(previewButtons[0]);

    expect(openMock).toHaveBeenCalledWith(
      "/api/preview?slug=post-one",
      "_blank",
      "noopener,noreferrer"
    );
  });
});

it("標題連到編輯頁，中文網址保留編碼連結，星號表達精選狀態", () => {
  const posts = mockPosts.map(post => ({ ...post, slug: "中文" }));
  render(<PostListClient posts={posts} />);
  const title = screen.getByRole("link", { name: "Post One" });
  expect(title).toHaveAttribute("href", "/admin/posts/1");
  expect(title).toHaveAttribute("title", "Post One");
  expect(title).toHaveClass("line-clamp-2");
  const view = screen.getByRole("link", { name: /檢視/ });
  expect(view).toHaveAttribute("title", "/blog/中文");
  expect(view).toHaveAttribute("href", "/blog/" + encodeURIComponent("中文"));
  expect(view).toHaveClass("truncate");
  expect(screen.getByRole("button", { name: /取消精選/, pressed: true })).toHaveTextContent("★");
  expect(screen.getByRole("button", { name: /設為精選/, pressed: false })).toHaveTextContent("☆");
  expect(screen.getByRole("table")).toHaveClass("table-fixed");
  expect(screen.getByRole("form", { name: "文章篩選" })).toHaveClass("sm:grid-cols-2", "lg:grid-cols-4");
});

it("合併時間後空狀態橫跨全部七欄", () => {
  render(<PostListClient posts={[]} />);
  expect(screen.getAllByRole("columnheader")).toHaveLength(7);
  expect(screen.getByRole("cell")).toHaveAttribute("colspan", "7");
});
