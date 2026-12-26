import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CategoryAdminClient } from "@/components/admin/category-admin-client";
import { NavigationProbe, pendingResponse } from "./pending-request";

// Mock fetch
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const mockCategories = [
  { purpose: "PROFESSIONAL" as const, id: "1", slug: "tech", name: "Technology", showInNav: true, navOrder: 1, postCount: 5, deletedAt: null },
  { purpose: "PROFESSIONAL" as const, id: "2", slug: "life", name: "Life", showInNav: false, navOrder: 2, postCount: 1, deletedAt: null },
  { purpose: "PROFESSIONAL" as const, id: "3", slug: "old", name: "Old", showInNav: false, navOrder: 3, postCount: 0, deletedAt: "2026-01-01T00:00:00.000Z" },
];

describe("CategoryAdminClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
  });

  it("分類表格放在可鍵盤捲動的具名區域", () => {
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    const region = screen.getByRole("region", { name: "分類管理資料表" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it("顯示既有異常代稱，修正後可儲存", async () => {
    const row = { ...mockCategories[0], slug: "/舊網址/" };
    render(<CategoryAdminClient initialCategories={[row]} />);
    expect(screen.getByText(/網址代稱.*斜線/)).toBeVisible();
    const save = screen.getByRole("button", { name: "儲存" });
    await userEvent.click(save);
    expect(fetchMock).not.toHaveBeenCalled();

    const input = screen.getByDisplayValue(row.slug);
    await userEvent.clear(input);
    await userEvent.type(input, "新網址");
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { ...row, slug: "新網址", affectedPosts: 5, homepageReferences: [] } }) });
    await userEvent.click(save);
    await userEvent.click(await screen.findByRole("button", { name: "確認儲存" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/categories/1", expect.objectContaining({
      method: "PUT", body: expect.stringContaining('"slug":"新網址"'),
    }));
  });

  it("只有空白的代稱不可新增", async () => {
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    await userEvent.type(screen.getByPlaceholderText("名稱（例如：策略）"), "Culture");
    await userEvent.type(screen.getByPlaceholderText("slug（例如：策略）"), "   ");
    expect(screen.getByRole("button", { name: "新增" })).toBeDisabled();
  });

  it("新增時送出去除首尾空白的代稱", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { ...mockCategories[0], id: "4", slug: "culture", name: "Culture" } }) });
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    await userEvent.type(screen.getByPlaceholderText("名稱（例如：策略）"), "Culture");
    await userEvent.type(screen.getByPlaceholderText("slug（例如：策略）"), " culture ");
    await userEvent.click(screen.getByRole("button", { name: "新增" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/categories", expect.objectContaining({
      method: "POST", body: expect.stringContaining('"slug":"culture"'),
    }));
  });

  it("儲存時送出去除首尾空白的代稱", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: mockCategories[0] }) });
    render(<CategoryAdminClient initialCategories={[{ ...mockCategories[0], slug: " tech " }]} />);
    await userEvent.click(screen.getByRole("button", { name: "儲存" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/categories/1", expect.objectContaining({
      method: "PUT", body: expect.stringContaining('"slug":"tech"'),
    }));
  });

  it("renders categories", () => {
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    expect(screen.getByDisplayValue("Technology")).toBeInTheDocument();
    expect(screen.getByDisplayValue("tech")).toBeInTheDocument();
    expect(screen.getByText("5 篇文章")).toBeInTheDocument();
  });

  it("searches, sorts by usage and restores from trash", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { id: "3" } }) });
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    await userEvent.type(screen.getByRole("searchbox", { name: "搜尋分類" }), "Life");
    expect(screen.queryByDisplayValue("Technology")).not.toBeInTheDocument();
    await userEvent.clear(screen.getByRole("searchbox", { name: "搜尋分類" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "分類排序" }), "usage-desc");
    expect(within(screen.getAllByRole("row")[1]).getByDisplayValue("Technology")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "垃圾桶" }));
    await userEvent.click(screen.getByRole("button", { name: "復原 Old" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/categories/3", expect.objectContaining({ method: "PATCH" }));
  });

  it("confirms safe merge and names the target", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { id: "1", movedPosts: 5 } }) });
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    const row = screen.getByDisplayValue("Technology").closest("tr") as HTMLElement;
    await userEvent.selectOptions(within(row).getByRole("combobox", { name: "Technology 合併目標" }), "2");
    await userEvent.click(within(row).getByRole("button", { name: "合併 Technology" }));
    expect(screen.getByRole("dialog", { name: "確認合併分類" })).toHaveTextContent("Life");
    await userEvent.click(screen.getByRole("button", { name: "確認合併" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/categories/1", expect.objectContaining({ body: JSON.stringify({ mergeIntoId: "2" }) }));
  });

  it("合併分類失敗時仍會關閉確認對話框並顯示錯誤", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ success: false, message: "合併失敗，請稍後再試" }) });
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    const row = screen.getByDisplayValue("Technology").closest("tr") as HTMLElement;
    await userEvent.selectOptions(within(row).getByRole("combobox", { name: "Technology 合併目標" }), "2");
    await userEvent.click(within(row).getByRole("button", { name: "合併 Technology" }));
    expect(screen.getByRole("dialog", { name: "確認合併分類" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "確認合併" }));

    expect(await screen.findByText("合併失敗，請稍後再試")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "確認合併分類" })).not.toBeInTheDocument();
  });

  it("creates a new category", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        data: { id: "4", slug: "culture", name: "Culture", showInNav: false, navOrder: 0, deletedAt: null },
      }),
    });

    render(<CategoryAdminClient initialCategories={mockCategories} />);

    // Fill new category form
    const nameInput = screen.getByPlaceholderText("名稱（例如：策略）");
    const slugInput = screen.getByPlaceholderText("slug（例如：策略）");
    await userEvent.type(nameInput, "Culture");
    await userEvent.type(slugInput, "culture");

    // Click create
    const createBtn = screen.getByRole("button", { name: "新增" });
    await userEvent.click(createBtn);

    expect(fetchMock).toHaveBeenCalledWith("/api/categories", expect.objectContaining({
        method: "POST",
        body: expect.stringContaining('"name":"Culture"'),
    }));

     await waitFor(() => {
      expect(screen.getByText("已新增")).toBeInTheDocument();
      // Input is cleared, so only the row has "Life"
      expect(screen.getAllByDisplayValue("Culture")).toHaveLength(1);
      
      // Verify input is cleared
      expect(nameInput).toHaveValue("");
    });
  });

  it("updates a category", async () => {
     fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: { id: "1", slug: "tech-updated", name: "Technology Updated", showInNav: true, navOrder: 2, deletedAt: null },
      }),
    });

    render(<CategoryAdminClient initialCategories={mockCategories} />);

    const row = screen.getByDisplayValue("Technology").closest("tr");
    expect(row).not.toBeNull();

    const nameInput = within(row as HTMLElement).getByDisplayValue("Technology");
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Technology Updated");

    const saveBtn = within(row as HTMLElement).getByText("儲存");
    await userEvent.click(saveBtn);

    expect(fetchMock).toHaveBeenCalledWith("/api/categories/1", expect.objectContaining({
      method: "PUT",
      body: expect.stringContaining("Technology Updated"),
    }));

    await waitFor(() => {
        expect(screen.getByText(/^已更新/)).toBeInTheDocument();
    });
  });

  it("儲存生活用途後再改代稱並隱藏，以已儲存的生活網址提示影響，放棄變更時還原用途", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { ...mockCategories[0], purpose: "LIFE" } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { affectedPosts: 5, homepageReferences: [] } }) });
    render(<CategoryAdminClient initialCategories={[mockCategories[0]]} />);
    const purpose = screen.getByLabelText("Technology 首頁用途");
    const save = screen.getByRole("button", { name: "儲存" });
    await userEvent.selectOptions(purpose, "LIFE");
    await userEvent.click(save);
    expect(await screen.findByRole("status")).toHaveTextContent("已更新");
    expect(screen.queryByRole("button", { name: "取消編輯 Technology" })).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Technology Slug"), "-new");
    await userEvent.selectOptions(purpose, "HIDDEN");
    await userEvent.click(save);
    const dialog = await screen.findByRole("dialog", { name: "確認儲存分類" });
    expect(dialog).toHaveTextContent("網址將由 /life/tech 改為 /category/tech-new。");
    expect(dialog).not.toHaveTextContent("自動轉址");
    expect(dialog).toHaveTextContent("回應 404");
    await userEvent.click(within(dialog).getByRole("button", { name: "取消" }));
    await userEvent.click(screen.getByRole("button", { name: "取消編輯 Technology" }));
    await userEvent.click(screen.getByRole("button", { name: "放棄變更" }));
    expect(purpose).toHaveValue("LIFE");
    expect(screen.getByLabelText("Technology Slug")).toHaveValue("tech");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("deletes a category", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { affectedPosts: 3 } }),
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { id: "1", affectedPosts: 3 } }),
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { id: "1" } }),
    });

    render(<CategoryAdminClient initialCategories={mockCategories} />);

    const row = screen.getByDisplayValue("Technology").closest("tr");
    const deleteBtn = within(row as HTMLElement).getByText("刪除");
    await userEvent.click(deleteBtn);

    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/categories/1", expect.objectContaining({
      method: "GET"
    }));
    expect(await screen.findByText(/3 篇文章/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "確認刪除" }));

    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/categories/1", expect.objectContaining({
      method: "DELETE"
    }));

    await waitFor(() => {
      expect(screen.queryByDisplayValue("Technology")).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("3 篇文章仍會保留");
    });

    await userEvent.click(screen.getByRole("button", { name: "復原" }));
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/categories/1", expect.objectContaining({
      method: "PATCH"
    }));
    expect(await screen.findByDisplayValue("Technology")).toBeInTheDocument();
  });

  it("刪除分類失敗時仍會關閉確認對話框並顯示錯誤", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { affectedPosts: 3 } }),
    });
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ success: false, message: "刪除失敗，請稍後再試" }),
    });

    render(<CategoryAdminClient initialCategories={mockCategories} />);
    const row = screen.getByDisplayValue("Technology").closest("tr");
    await userEvent.click(within(row as HTMLElement).getByText("刪除"));
    expect(await screen.findByText(/3 篇文章/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "確認刪除" }));

    expect(await screen.findByText("刪除失敗，請稍後再試")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "確認刪除分類" })).not.toBeInTheDocument();
  });
});

describe("CategoryAdminClient 請求進行中與完成後", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  /** 填妥新增欄位與合併目標，讓四個操作按鈕在送出前都可使用。 */
  async function renderReady() {
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    await userEvent.type(screen.getByPlaceholderText("slug（例如：策略）"), "culture");
    await userEvent.type(screen.getByPlaceholderText("名稱（例如：策略）"), "Culture");
    const row = within(screen.getByDisplayValue("Technology").closest("tr") as HTMLElement);
    await userEvent.selectOptions(row.getByRole("combobox", { name: "Technology 合併目標" }), "2");
    return {
      create: screen.getByRole("button", { name: "新增" }),
      save: row.getByRole("button", { name: "儲存" }),
      remove: row.getByRole("button", { name: "刪除" }),
      merge: row.getByRole("button", { name: "合併 Technology" }),
    };
  }

  type Buttons = Awaited<ReturnType<typeof renderReady>>;

  /** 送出指定操作，回傳實際觸發請求的按鈕。 */
  const operations: Array<[string, (buttons: Buttons) => Promise<HTMLElement>]> = [
    ["新增", async ({ create }) => { await userEvent.click(create); return create; }],
    ["儲存", async ({ save }) => { await userEvent.click(save); return save; }],
    ["查詢刪除影響", async ({ remove }) => { await userEvent.click(remove); return remove; }],
    ["刪除", async ({ remove }) => {
      fetchMock.mockReturnValueOnce(Promise.resolve({ ok: true, json: async () => ({ success: true, data: { affectedPosts: 3 } }) }));
      await userEvent.click(remove);
      const confirm = screen.getByRole("button", { name: "確認刪除" });
      await userEvent.click(confirm);
      return confirm;
    }],
    ["合併", async ({ merge }) => {
      await userEvent.click(merge);
      const confirm = screen.getByRole("button", { name: "確認合併" });
      await userEvent.click(confirm);
      return confirm;
    }],
  ];

  it.each(operations)("%s：進行中停用按鈕並忽略重複送出，失敗後顯示訊息且可再操作", async (name, submit) => {
    const buttons = await renderReady();
    const response = pendingResponse();
    // 「刪除」會先消耗一次影響查詢的回應，因此以預設回傳值提供未完成的請求。
    fetchMock.mockReturnValue(response.promise);

    const trigger = await submit(buttons);
    const calls = fetchMock.mock.calls.length;

    expect(trigger).toBeDisabled();
    for (const button of Object.values(buttons)) expect(button).toBeDisabled();
    await userEvent.click(trigger);
    expect(fetchMock).toHaveBeenCalledTimes(calls);

    response.fail(`${name}失敗訊息`);

    expect(await screen.findByText(`${name}失敗訊息`)).toBeInTheDocument();
    for (const button of Object.values(buttons)) await waitFor(() => expect(button).toBeEnabled());
  });

  it("重新送出時先清除上一次的訊息", async () => {
    const { save } = await renderReady();
    fetchMock.mockRejectedValueOnce(new Error("網路中斷"));
    await userEvent.click(save);
    expect(await screen.findByText("網路中斷")).toBeInTheDocument();

    fetchMock.mockReturnValueOnce(pendingResponse().promise);
    await userEvent.click(save);

    expect(screen.queryByText("網路中斷")).not.toBeInTheDocument();
  });

  it("儲存進行中仍可切換到其他頁面", async () => {
    render(
      <>
        <CategoryAdminClient initialCategories={[mockCategories[0]]} />
        <NavigationProbe />
      </>,
    );
    const response = pendingResponse();
    fetchMock.mockReturnValueOnce(response.promise);
    await userEvent.click(screen.getByRole("button", { name: "儲存" }));

    await userEvent.click(screen.getByRole("button", { name: "目前頁面" }));

    expect(screen.getByRole("button", { name: "下一頁" })).toBeInTheDocument();
    response.succeed(mockCategories[0]);
    expect(await screen.findByText(/^已更新/)).toBeInTheDocument();
  });

  it("刪除後復原時，請求完成前不可重複送出", async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { affectedPosts: 3 } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { ...mockCategories[0], affectedPosts: 3 } }) })
      .mockReturnValue(new Promise(() => {}));
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    await userEvent.click(within(screen.getByDisplayValue("Technology").closest("tr") as HTMLElement).getByRole("button", { name: "刪除" }));
    await userEvent.click(await screen.findByRole("button", { name: "確認刪除" }));

    await userEvent.dblClick(await screen.findByRole("button", { name: "復原" }));

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("從垃圾桶復原時，請求完成前不可重複送出", async () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    await userEvent.click(screen.getByRole("button", { name: "垃圾桶" }));

    await userEvent.dblClick(screen.getByRole("button", { name: "復原 Old" }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("從垃圾桶復原成功後移出垃圾桶，失敗時保留並顯示訊息", async () => {
    render(<CategoryAdminClient initialCategories={mockCategories} />);
    await userEvent.click(screen.getByRole("button", { name: "垃圾桶" }));
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ success: false, message: "復原失敗訊息" }) });
    await userEvent.click(screen.getByRole("button", { name: "復原 Old" }));
    expect(await screen.findByText("復原失敗訊息")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Old")).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { id: "3" } }) });
    await userEvent.click(screen.getByRole("button", { name: "復原 Old" }));

    expect(await screen.findByText("已復原分類")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Old")).not.toBeInTheDocument();
  });

  it("合併成功後更新列表與文章數", async () => {
    const { merge } = await renderReady();
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { id: "1", movedPosts: 5 } }) });
    await userEvent.click(merge);
    await userEvent.click(screen.getByRole("button", { name: "確認合併" }));

    expect(await screen.findByText("已合併 5 篇文章關聯")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Technology")).not.toBeInTheDocument();
    expect(screen.getByText("6 篇文章")).toBeInTheDocument();
  });
});

it("新增預設專業，跨用途合併說明目標用途", async () => {
  render(<CategoryAdminClient initialCategories={[mockCategories[0], { ...mockCategories[1], purpose: "LIFE" }]} />);
  expect(screen.getByLabelText("新分類首頁用途")).toHaveValue("PROFESSIONAL");
  expect(screen.getByLabelText("Life 首頁用途")).toHaveValue("LIFE");
  await userEvent.selectOptions(screen.getByLabelText("Technology 合併目標"), "2");
  await userEvent.click(screen.getByLabelText("合併 Technology"));
  expect(screen.getByRole("dialog")).toHaveTextContent("文章會改為目標分類的用途（生活）");
});

it("名稱與 Slug 同欄，合併選單固定寬度", () => {
  render(<CategoryAdminClient initialCategories={mockCategories} />);
  expect(screen.getByRole("columnheader", { name: "名稱／Slug" })).toBeInTheDocument();
  const name = mockCategories[0].name;
  expect(screen.getByLabelText(name + " 名稱").closest("td")).toContainElement(screen.getByLabelText(name + " Slug"));
  expect(screen.getByLabelText(name + " 合併目標")).toHaveClass("w-36");
  expect(screen.getByRole("button", { name: "新增" })).toHaveClass("self-end");
});
