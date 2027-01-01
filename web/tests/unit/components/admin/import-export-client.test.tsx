import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImportExportClient } from "@/components/admin/import-export-client";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
URL.createObjectURL = vi.fn(() => "blob:test");
URL.revokeObjectURL = vi.fn();

const post = { slug: "a", title: "文章甲", content: "<p>a</p>" };
const file = (content: string, name = "posts.json") => new File([content], name, { type: "application/json" });
const chooser = () => screen.getByLabelText(/選擇檔案/);

beforeEach(() => {
  fetchMock.mockReset();
  click.mockClear();
});

describe("匯出", () => {
  it("成功時下載檔案並回報", async () => {
    fetchMock.mockResolvedValue({ ok: true, blob: async () => new Blob(["[]"]) });
    render(<ImportExportClient />);
    await userEvent.click(screen.getByRole("button", { name: "匯出為 JSON" }));
    expect(await screen.findByRole("status")).toHaveTextContent("匯出成功");
    expect(click).toHaveBeenCalledOnce();
  });

  it("伺服器拒絕時不下載檔案，並顯示錯誤", async () => {
    fetchMock.mockResolvedValue({ ok: false, blob: async () => new Blob(["{}"]) });
    render(<ImportExportClient />);
    await userEvent.click(screen.getByRole("button", { name: "匯出為 Markdown (ZIP)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("匯出失敗");
    expect(click).not.toHaveBeenCalled();
  });
});

describe("匯入", () => {
  it("可用鍵盤選到檔案欄位", async () => {
    render(<ImportExportClient />);
    const target = chooser();
    for (let i = 0; i < 10 && document.activeElement !== target; i += 1) {
      await userEvent.tab();
    }
    expect(target).toHaveFocus();
  });

  it("匯入結果列出需要重新確認的項目", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: {
      message: "匯入完成：0 新增，1 更新，0 略過", errors: [], notices: ["demo：品牌名稱需重新確認，已維持不公開"],
    } }) });
    render(<ImportExportClient />);
    await userEvent.upload(chooser(), file(JSON.stringify([post])));
    await userEvent.click(await screen.findByRole("button", { name: "確認匯入" }));

    expect(await screen.findByText(/demo：品牌名稱需重新確認/)).toBeVisible();
  });

  it("先預覽，確認後才寫入並帶上重複處理方式", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { message: "已匯入 1 篇", errors: [] } }) });
    render(<ImportExportClient />);
    await userEvent.click(screen.getByRole("radio", { name: "覆蓋" }));
    await userEvent.upload(chooser(), file(JSON.stringify([post])));
    expect(await screen.findByText("文章甲")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "確認匯入" }));
    expect(await screen.findByRole("status")).toHaveTextContent("已匯入 1 篇");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).mode).toBe("overwrite");
  });

  it("取消後不寫入", async () => {
    render(<ImportExportClient />);
    await userEvent.upload(chooser(), file(JSON.stringify([post])));
    await userEvent.click(await screen.findByRole("button", { name: "取消" }));
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([["無法解析", "{"], ["沒有任何文章", "[]"]])("檔案%s時說明原因", async (reason, content) => {
    render(<ImportExportClient />);
    await userEvent.upload(chooser(), file(content));
    expect(await screen.findByRole("alert")).toHaveTextContent(reason);
  });

  it("伺服器拒絕時保留預覽供重試", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ success: false, message: "沒有權限" }) });
    render(<ImportExportClient />);
    await userEvent.upload(chooser(), file(JSON.stringify([post])));
    await userEvent.click(await screen.findByRole("button", { name: "確認匯入" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("沒有權限");
    expect(screen.getByTestId("import-preview")).toBeInTheDocument();
  });
});
