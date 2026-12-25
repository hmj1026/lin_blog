import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CategoryAdminClient } from "@/components/admin/category-admin-client";
import { TagAdminClient } from "@/components/admin/tag-admin-client";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const category = { purpose: "PROFESSIONAL" as const, id: "1", slug: "tech", name: "科技", showInNav: true, navOrder: 1, postCount: 5, deletedAt: null };
const tag = { id: "1", slug: "react", name: "React", postCount: 8, deletedAt: null };
const respond = (data: unknown) => ({ ok: true, json: async () => ({ success: true, data }) });
const usage = (homepageReferences: string[] = []) => respond({ affectedPosts: 4, homepageReferences });
const writes = () => fetchMock.mock.calls.filter(([, init]) => init?.method !== "GET");

async function retype(label: string, value: string) {
  const input = screen.getByLabelText(label);
  await userEvent.clear(input);
  await userEvent.type(input, value);
}
const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => fetchMock.mockReset());

describe.each([
  { kind: "分類", render: () => render(<CategoryAdminClient initialCategories={[category]} />), slugLabel: "科技 Slug", from: "/category/tech", posts: 4, first: () => fetchMock.mockResolvedValueOnce(usage()) },
  { kind: "標籤", render: () => render(<TagAdminClient initialTags={[tag]} />), slugLabel: "React Slug", from: "/tag/react", posts: 8, first: () => {} },
])("$kind代稱變更提示", ({ kind, render: show, slugLabel, from, posts, first }) => {
  const to = from.replace(/[^/]+$/, "新網址");

  it("顯示新舊網址、文章數與轉址說明，確認後才儲存", async () => {
    show();
    await retype(slugLabel, "新網址");
    first();
    await click("儲存");

    const dialog = await screen.findByRole("dialog", { name: `確認儲存${kind}` });
    expect(dialog).toHaveTextContent(from);
    expect(dialog).toHaveTextContent(to);
    expect(dialog).toHaveTextContent("舊網址會自動轉址");
    expect(dialog).toHaveTextContent(`${posts} 篇文章`);
    expect(writes()).toEqual([]);

    fetchMock.mockResolvedValueOnce(respond({}));
    await click("確認儲存");
    expect(writes()).toHaveLength(1);
    expect(writes()[0][1]).toMatchObject({ method: "PUT", body: expect.stringContaining('"slug":"新網址"') });
    expect(await screen.findByText(/^已更新/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("取消後不儲存，保留輸入", async () => {
    show();
    await retype(slugLabel, "新網址");
    first();
    await click("儲存");
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "取消" }));

    expect(writes()).toEqual([]);
    expect(screen.getByLabelText(slugLabel)).toHaveValue("新網址");
  });
});

describe("分類使用量檢查", () => {
  it("隱藏分類前顯示文章數與首頁引用", async () => {
    render(<CategoryAdminClient initialCategories={[category]} />);
    await userEvent.selectOptions(screen.getByLabelText("科技 首頁用途"), "HIDDEN");
    fetchMock.mockResolvedValueOnce(usage(["知識主題", "最新文章"]));
    await click("儲存");

    const dialog = await screen.findByRole("dialog", { name: "確認儲存分類" });
    expect(dialog).toHaveTextContent("4 篇文章");
    expect(dialog).toHaveTextContent("首頁引用：知識主題、最新文章");
    expect(dialog).toHaveTextContent("文章仍可閱讀");
    expect(writes()).toEqual([]);
  });

  it("刪除分類前顯示文章數與首頁引用", async () => {
    render(<CategoryAdminClient initialCategories={[category]} />);
    fetchMock.mockResolvedValueOnce(usage(["生活靈感"]));
    await click("刪除");

    const dialog = await screen.findByRole("dialog", { name: "確認刪除分類" });
    expect(dialog).toHaveTextContent("4 篇文章");
    expect(dialog).toHaveTextContent("首頁引用：生活靈感");
  });

  it("首頁沒有引用時明確說明", async () => {
    render(<CategoryAdminClient initialCategories={[category]} />);
    fetchMock.mockResolvedValueOnce(usage());
    await click("刪除");
    expect(await screen.findByRole("dialog")).toHaveTextContent("首頁沒有引用");
  });

  it("無法取得使用量時不儲存", async () => {
    render(<CategoryAdminClient initialCategories={[category]} />);
    await retype("科技 Slug", "新網址");
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ success: false, message: "查詢失敗訊息" }) });
    await click("儲存");

    expect(await screen.findByText("查詢失敗訊息")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it("刪除標籤前顯示文章數", async () => {
    render(<TagAdminClient initialTags={[tag]} />);
    await click("刪除");
    expect(screen.getByRole("dialog", { name: "確認刪除標籤" })).toHaveTextContent("8 篇文章");
  });
});
