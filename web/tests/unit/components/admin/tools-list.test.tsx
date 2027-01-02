import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ToolsList } from "@/components/admin/tools-list";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

describe("行銷工具箱", () => {
  it("顯示工具內容摘要與上架狀態", () => {
    const row = { summary: "", published: true, hasPendingChanges: false };
    render(<ToolsList tools={[
      { ...row, id: "1", kind: "CHECKLIST", name: "清單", detail: "2 個項目", published: false },
      { ...row, id: "2", kind: "PROMPTS", name: "指令", detail: "1 組指令", hasPendingChanges: true },
      { ...row, id: "3", kind: "ARTICLE", name: "圖文", detail: "圖文內容開頭" },
    ]} />);
    expect(screen.getByText("2 個項目")).toBeVisible();
    expect(screen.getByText("1 組指令")).toBeVisible();
    expect(screen.getByText("未上架")).toBeVisible();
    expect(screen.getByText("有未發布的變更")).toBeVisible();
    expect(screen.getByText("已上架")).toBeVisible();
    expect(screen.getByRole("link", { name: "編輯清單" })).toHaveAttribute("href", "/admin/tools/1");
  });

  it("先選類型，填名稱與代稱後建立並前往編輯", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ success: true, data: { id: "new-id" } }), { status: 201, headers: { "Content-Type": "application/json" } }));
    render(<ToolsList tools={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "新增工具" }));
    expect(screen.getByText(/互動工具由工程師製作/)).toBeVisible();
    for (const label of ["檢查清單", "指令庫", "圖文說明", "下載模板"]) expect(screen.getByRole("button", { name: label })).toBeVisible();
    expect(screen.queryByLabelText("名稱")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /檢查清單/ }));
    fireEvent.change(screen.getByLabelText("名稱"), { target: { value: "我的清單" } });
    fireEvent.change(screen.getByLabelText("英文代稱"), { target: { value: "my-list" } });
    fireEvent.click(screen.getByRole("button", { name: "建立工具" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/tools/new-id"));
    expect(fetcher).toHaveBeenCalledWith("/api/tools", expect.objectContaining({ method: "POST" }));
    const options = fetcher.mock.calls[0][1];
    expect(JSON.parse(String(options?.body))).toMatchObject({ kind: "CHECKLIST", calculatorKey: null, slug: "my-list", content: { name: "我的清單", items: [] } });
    fetcher.mockRestore();
  });
});
