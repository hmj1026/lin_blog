import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TagAdminClient } from "@/components/admin/tag-admin-client";
import { NavigationProbe, pendingResponse } from "./pending-request";

// Mock fetch
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const mockTags = [
  { id: "1", slug: "react", name: "React", postCount: 8, deletedAt: null },
  { id: "2", slug: "next", name: "Next", postCount: 3, deletedAt: null },
  { id: "3", slug: "old", name: "Old", postCount: 0, deletedAt: "2026-01-01T00:00:00.000Z" },
];

describe("TagAdminClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
  });

  it("標籤表格放在可鍵盤捲動的具名區域", () => {
    render(<TagAdminClient initialTags={mockTags} />);
    const region = screen.getByRole("region", { name: "標籤管理資料表" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it("顯示既有異常代稱，修正後可儲存", async () => {
    const row = { ...mockTags[0], slug: "/舊網址/" };
    render(<TagAdminClient initialTags={[row]} />);
    expect(screen.getByText(/網址代稱.*斜線/)).toBeVisible();
    const save = screen.getByRole("button", { name: "儲存" });
    await userEvent.click(save);
    expect(fetchMock).not.toHaveBeenCalled();

    const input = screen.getByDisplayValue(row.slug);
    await userEvent.clear(input);
    await userEvent.type(input, "新網址");
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { ...row, slug: "新網址" } }) });
    await userEvent.click(save);
    await userEvent.click(screen.getByRole("button", { name: "確認儲存" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/tags/1", expect.objectContaining({
      method: "PUT", body: expect.stringContaining('"slug":"新網址"'),
    }));
  });

  it("只有空白的代稱不可新增", async () => {
    render(<TagAdminClient initialTags={mockTags} />);
    await userEvent.type(screen.getByPlaceholderText("名稱（例如：Growth）"), "Vue");
    await userEvent.type(screen.getByPlaceholderText("slug（例如：growth）"), "   ");
    expect(screen.getByRole("button", { name: "新增" })).toBeDisabled();
  });

  it("新增時送出去除首尾空白的代稱", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { ...mockTags[0], id: "4", slug: "vue", name: "Vue" } }) });
    render(<TagAdminClient initialTags={mockTags} />);
    await userEvent.type(screen.getByPlaceholderText("名稱（例如：Growth）"), "Vue");
    await userEvent.type(screen.getByPlaceholderText("slug（例如：growth）"), " vue ");
    await userEvent.click(screen.getByRole("button", { name: "新增" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/tags", expect.objectContaining({
      method: "POST", body: expect.stringContaining('"slug":"vue"'),
    }));
  });

  it("儲存時送出去除首尾空白的代稱", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: mockTags[0] }) });
    render(<TagAdminClient initialTags={[{ ...mockTags[0], slug: " react " }]} />);
    await userEvent.click(screen.getByRole("button", { name: "儲存" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/tags/1", expect.objectContaining({
      method: "PUT", body: expect.stringContaining('"slug":"react"'),
    }));
  });

  it("renders tags", () => {
    render(<TagAdminClient initialTags={mockTags} />);
    expect(screen.getByDisplayValue("React")).toBeInTheDocument();
    expect(screen.getByDisplayValue("react")).toBeInTheDocument();
    expect(screen.getByText("8 篇文章")).toBeInTheDocument();
  });

  it("supports search, usage sorting and trash restore", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { id: "3" } }) });
    render(<TagAdminClient initialTags={mockTags} />);
    await userEvent.type(screen.getByRole("searchbox", { name: "搜尋標籤" }), "Next");
    expect(screen.queryByDisplayValue("React")).not.toBeInTheDocument();
    await userEvent.clear(screen.getByRole("searchbox", { name: "搜尋標籤" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "標籤排序" }), "usage-desc");
    expect(within(screen.getAllByRole("row")[1]).getByDisplayValue("React")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "垃圾桶" }));
    await userEvent.click(screen.getByRole("button", { name: "復原 Old" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/tags/3", expect.objectContaining({ method: "PATCH" }));
  });

  it("requires confirmation before merging", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { id: "1", movedPosts: 8 } }) });
    render(<TagAdminClient initialTags={mockTags} />);
    const row = screen.getByDisplayValue("React").closest("tr") as HTMLElement;
    await userEvent.selectOptions(within(row).getByRole("combobox", { name: "React 合併目標" }), "2");
    await userEvent.click(within(row).getByRole("button", { name: "合併 React" }));
    await userEvent.click(screen.getByRole("button", { name: "確認合併" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/tags/1", expect.objectContaining({ body: JSON.stringify({ mergeIntoId: "2" }) }));
  });

  it("合併標籤失敗時仍會關閉確認對話框並顯示錯誤", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ success: false, message: "合併失敗，請稍後再試" }) });
    render(<TagAdminClient initialTags={mockTags} />);
    const row = screen.getByDisplayValue("React").closest("tr") as HTMLElement;
    await userEvent.selectOptions(within(row).getByRole("combobox", { name: "React 合併目標" }), "2");
    await userEvent.click(within(row).getByRole("button", { name: "合併 React" }));
    expect(screen.getByRole("dialog", { name: "確認合併標籤" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "確認合併" }));

    expect(await screen.findByText("合併失敗，請稍後再試")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "確認合併標籤" })).not.toBeInTheDocument();
  });

  it("creates a new tag", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        data: { id: "4", slug: "vue", name: "Vue", deletedAt: null },
      }),
    });

    render(<TagAdminClient initialTags={mockTags} />);

    // Fill new tag form
    const nameInput = screen.getByPlaceholderText("名稱（例如：Growth）");
    const slugInput = screen.getByPlaceholderText("slug（例如：growth）");
    await userEvent.type(nameInput, "Vue");
    await userEvent.type(slugInput, "vue");

    // Click create
    const createBtn = screen.getByRole("button", { name: "新增" });
    await userEvent.click(createBtn);

    expect(fetchMock).toHaveBeenCalledWith("/api/tags", expect.objectContaining({
        method: "POST",
        body: expect.stringContaining('"name":"Vue"'),
    }));

     await waitFor(() => {
      expect(screen.getByText("已新增")).toBeInTheDocument();
      // Input cleared logic same as Category
      expect(screen.getAllByDisplayValue("Vue")).toHaveLength(1);
      expect(nameInput).toHaveValue("");
    });
  });

  it("updates a tag", async () => {
     fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: { id: "1", slug: "react-js", name: "React JS", deletedAt: null },
      }),
    });

    render(<TagAdminClient initialTags={mockTags} />);

    const row = screen.getByDisplayValue("React").closest("tr");
    expect(row).not.toBeNull();

    const nameInput = within(row as HTMLElement).getByDisplayValue("React");
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "React JS");

    const saveBtn = within(row as HTMLElement).getByText("儲存");
    await userEvent.click(saveBtn);

    expect(fetchMock).toHaveBeenCalledWith("/api/tags/1", expect.objectContaining({
      method: "PUT",
      body: expect.stringContaining("React JS"),
    }));

    await waitFor(() => {
        expect(screen.getByText(/^已更新/)).toBeInTheDocument();
    });
  });

  it("deletes a tag", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });

    render(<TagAdminClient initialTags={mockTags} />);

    const row = screen.getByDisplayValue("React").closest("tr");
    const deleteBtn = within(row as HTMLElement).getByText("刪除");
    await userEvent.click(deleteBtn);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "確認刪除標籤" })).toBeInTheDocument();
    expect(within(screen.getByRole("dialog", { name: "確認刪除標籤" })).getByText(/React/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "確認刪除" }));

     expect(fetchMock).toHaveBeenCalledWith("/api/tags/1", expect.objectContaining({
      method: "DELETE"
    }));

    await waitFor(() => {
      expect(screen.queryByDisplayValue("React")).not.toBeInTheDocument();
    });
  });
});

describe("TagAdminClient 請求進行中與完成後", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  /** 填妥新增欄位與合併目標，讓四個操作按鈕在送出前都可使用。 */
  async function renderReady() {
    render(<TagAdminClient initialTags={mockTags} />);
    await userEvent.type(screen.getByPlaceholderText("slug（例如：growth）"), "vue");
    await userEvent.type(screen.getByPlaceholderText("名稱（例如：Growth）"), "Vue");
    const row = within(screen.getByDisplayValue("React").closest("tr") as HTMLElement);
    await userEvent.selectOptions(row.getByRole("combobox", { name: "React 合併目標" }), "2");
    return {
      create: screen.getByRole("button", { name: "新增" }),
      save: row.getByRole("button", { name: "儲存" }),
      remove: row.getByRole("button", { name: "刪除" }),
      merge: row.getByRole("button", { name: "合併 React" }),
    };
  }

  type Buttons = Awaited<ReturnType<typeof renderReady>>;

  /** 送出指定操作，回傳實際觸發請求的按鈕。 */
  const operations: Array<[string, (buttons: Buttons) => Promise<HTMLElement>]> = [
    ["新增", async ({ create }) => { await userEvent.click(create); return create; }],
    ["儲存", async ({ save }) => { await userEvent.click(save); return save; }],
    ["刪除", async ({ remove }) => {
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
    fetchMock.mockReturnValue(response.promise);

    const trigger = await submit(buttons);

    expect(trigger).toBeDisabled();
    for (const button of Object.values(buttons)) expect(button).toBeDisabled();
    await userEvent.click(trigger);
    expect(fetchMock).toHaveBeenCalledTimes(1);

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
        <TagAdminClient initialTags={[mockTags[0]]} />
        <NavigationProbe />
      </>,
    );
    const response = pendingResponse();
    fetchMock.mockReturnValueOnce(response.promise);
    await userEvent.click(screen.getByRole("button", { name: "儲存" }));

    await userEvent.click(screen.getByRole("button", { name: "目前頁面" }));

    expect(screen.getByRole("button", { name: "下一頁" })).toBeInTheDocument();
    response.succeed(mockTags[0]);
    expect(await screen.findByText(/^已更新/)).toBeInTheDocument();
  });

  it("從垃圾桶復原時，請求完成前不可重複送出", async () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<TagAdminClient initialTags={mockTags} />);
    await userEvent.click(screen.getByRole("button", { name: "垃圾桶" }));

    await userEvent.dblClick(screen.getByRole("button", { name: "復原 Old" }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("從垃圾桶復原成功後移出垃圾桶，失敗時保留並顯示訊息", async () => {
    render(<TagAdminClient initialTags={mockTags} />);
    await userEvent.click(screen.getByRole("button", { name: "垃圾桶" }));
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ success: false, message: "復原失敗訊息" }) });
    await userEvent.click(screen.getByRole("button", { name: "復原 Old" }));
    expect(await screen.findByText("復原失敗訊息")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Old")).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { id: "3" } }) });
    await userEvent.click(screen.getByRole("button", { name: "復原 Old" }));

    expect(await screen.findByText("已復原標籤")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Old")).not.toBeInTheDocument();
  });

  it("合併成功後更新列表與文章數", async () => {
    const { merge } = await renderReady();
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { id: "1", movedPosts: 8 } }) });
    await userEvent.click(merge);
    await userEvent.click(screen.getByRole("button", { name: "確認合併" }));

    expect(await screen.findByText("已合併 8 篇文章關聯")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("React")).not.toBeInTheDocument();
    expect(screen.getByText("11 篇文章")).toBeInTheDocument();
  });
});

it("名稱與 Slug 同欄，合併選單固定寬度", () => {
  render(<TagAdminClient initialTags={mockTags} />);
  expect(screen.getByRole("columnheader", { name: "名稱／Slug" })).toBeInTheDocument();
  const name = mockTags[0].name;
  expect(screen.getByLabelText(name + " 名稱").closest("td")).toContainElement(screen.getByLabelText(name + " Slug"));
  expect(screen.getByLabelText(name + " 合併目標")).toHaveClass("w-36");
  expect(screen.getByRole("button", { name: "新增" })).toHaveClass("self-end");
});
