import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ToolEditor } from "@/components/admin/tool-editor";
import type { Tool } from "@/modules/tools/client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/components/admin/media-picker", () => ({ MediaPicker: ({ onSelect }: { onSelect: (image: { src: string; alt: string }) => void }) => <button onClick={() => onSelect({ src: "/uploads/share.jpg", alt: "" })}>選擇分享圖片</button> }));
vi.mock("@/components/admin/tiptap-editor", () => ({ TiptapEditor: ({ disabled }: { disabled?: boolean }) => <div data-disabled={disabled}>圖文編輯器</div> }));
const common = { name: "工具", summary: "介紹", whenToUse: "", next: { type: "none" as const }, seoTitle: "", seoDescription: "", ogImage: "" };
const cases: Tool[] = [
  { kind: "CHECKLIST", calculatorKey: null, slug: "tool", content: { ...common, items: [{ id: "a", text: "第一項", important: false }, { id: "b", text: "第二項", important: true }] } },
  { kind: "PROMPTS", calculatorKey: null, slug: "tool", content: { ...common, prompts: [{ id: "p", title: "指令", when: "", text: "內容" }] } },
  { kind: "DOWNLOAD", calculatorKey: null, slug: "tool", content: { ...common, text: "說明", url: "https://example.com" } },
  { kind: "ARTICLE", calculatorKey: null, slug: "tool", content: { ...common, html: "<p>內容</p>" } },
  { kind: "CALCULATOR", calculatorKey: "ad-budget", slug: "tool", content: { ...common, defaults: { deals: 20 } } },
];
const show = (tool: Tool, published = false) => render(<ToolEditor id="1" initial={tool} draft={null} publicRevision={4} published={published} posts={[]} />);

describe("工具編輯頁", () => {
  it.each([[0, "第 1 項"], [1, "第 1 則標題"], [2, "下載說明"], [3, "圖文編輯器"], [4, "每月想成交幾筆"]] as const)("顯示類型 %i 的欄位", (index, label) => {
    show(cases[index]);
    expect(index < 2 ? screen.getByLabelText(label) : screen.getByText(label, { exact: false })).toBeInTheDocument();
  });
  it("選擇分享圖後顯示縮圖，移除後隱藏", () => {
    show(cases[0]);
    fireEvent.click(screen.getByRole("button", { name: "選擇分享圖片" }));
    expect(screen.getByRole("img", { name: "分享圖預覽" })).toHaveAttribute("src", "/uploads/share.jpg");
    fireEvent.click(screen.getByRole("button", { name: "移除分享圖" }));
    expect(screen.queryByRole("img", { name: "分享圖預覽" })).not.toBeInTheDocument();
  });
  it("排序與移除後焦點留在合理位置", () => {
    show(cases[0]);
    fireEvent.click(screen.getByRole("button", { name: "上移第 2 項" }));
    expect(screen.getAllByLabelText(/^第 \d+ 項$/)[0]).toHaveValue("第二項");
    expect(screen.getByRole("button", { name: "下移第 1 項" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "移除第 1 項" }));
    expect(screen.getByLabelText("第 1 項")).toHaveFocus();
  });
  it("未上架與已上架顯示不同發布按鈕", () => {
    const view = show(cases[0]);
    expect(screen.getByRole("button", { name: "上架" })).toBeVisible();
    view.unmount();
    show(cases[0], true);
    expect(screen.getByRole("button", { name: "發布更新" })).toBeVisible();
  });
  it("列出全部上架問題並移至第一個欄位", async () => {
    const invalid: Tool = { ...cases[0], content: { ...cases[0].content, name: "", summary: "", items: [{ id: "a", text: "", important: false }] } } as Tool;
    show(invalid);
    fireEvent.click(screen.getByRole("button", { name: "上架" }));
    await waitFor(() => expect(screen.getByLabelText("名稱")).toHaveFocus());
    expect(screen.getByText(/請填寫第 1 項內容/)).toBeVisible();
    expect(screen.getByText(/請輸入解決什麼問題/)).toBeVisible();
  });
  it("發布帶上畫面預期的上架狀態；別人已下架時不發布，按鈕改為上架", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ success: false, message: "工具已被下架，這次沒有發布", code: "PUBLISH_STATE_CHANGED" }, { status: 412 }),
    );
    const saved = { content: cases[0], revision: 2, editorName: null, updatedAt: "2027-01-01T00:00:00Z" };
    const editor = (published: boolean) => <ToolEditor id="1" initial={cases[0]} draft={saved} publicRevision={4} published={published} posts={[]} />;
    const view = render(editor(true));
    fireEvent.click(screen.getByRole("button", { name: "發布更新" }));
    await waitFor(() => expect(screen.getByText(/工具已被下架，這次沒有發布/)).toBeVisible());
    expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toMatchObject({ revision: 2, published: true });
    // 重新整理帶回目前的狀態
    view.rerender(editor(false));
    expect(screen.getByRole("button", { name: "上架" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "下架" })).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });
  it("儲存失敗只標紅欄位，不移走正在輸入的焦點", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ success: false, message: "代稱格式或長度不正確", field: "slug" }, { status: 400 }));
    show(cases[0]);
    const name = screen.getByLabelText("名稱");
    name.focus();
    fireEvent.change(name, { target: { value: "改名" } });
    fireEvent.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => expect(screen.getByLabelText("代稱")).toHaveAttribute("aria-invalid", "true"));
    expect(name).toHaveFocus();
    vi.restoreAllMocks();
  });
  it("下架後可直接繼續編輯，按鈕改為上架", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ success: true, data: null }));
    show(cases[0], true);
    fireEvent.click(screen.getByRole("button", { name: "下架" }));
    await waitFor(() => expect(screen.getByText("工具已下架，訪客看不到了。")).toBeVisible());
    expect(screen.getByLabelText("名稱")).toBeEnabled();
    expect(screen.getByRole("button", { name: "上架" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "下架" })).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });
  it("下架進行中鎖住輸入與內文編輯器", async () => {
    let respond!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockReturnValueOnce(new Promise((resolve) => { respond = resolve; }));
    show(cases[3], true);
    fireEvent.click(screen.getByRole("button", { name: "下架" }));
    expect(screen.getByLabelText("名稱")).toBeDisabled();
    expect(screen.getByText("圖文編輯器")).toHaveAttribute("data-disabled", "true");
    respond(Response.json({ success: true, data: null }));
    await waitFor(() => expect(screen.getByLabelText("名稱")).toBeEnabled());
    vi.restoreAllMocks();
  });
  it("欄位改好後清掉紅色提示", async () => {
    show({ ...cases[0], content: { ...cases[0].content, name: "" } } as Tool);
    fireEvent.click(screen.getByRole("button", { name: "上架" }));
    const name = screen.getByLabelText("名稱");
    await waitFor(() => expect(name).toHaveAttribute("aria-invalid", "true"));
    fireEvent.change(name, { target: { value: "補好了" } });
    expect(name).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText("請輸入名稱")).not.toBeInTheDocument();
  });
  it("分享圖的問題與欄位關聯", async () => {
    show({ ...cases[0], content: { ...cases[0].content, ogImage: "javascript:alert(1)" } } as Tool);
    fireEvent.click(screen.getByRole("button", { name: "上架" }));
    await waitFor(() => expect(screen.getByRole("group", { name: "分享圖" })).toHaveAccessibleDescription(/圖片網址/));
  });
  it("改選一篇文章時不自動代入，未選也能儲存，上架時才擋", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ success: true, data: { revision: 1, editorName: null, updatedAt: "2027-01-01T00:00:00Z" } }));
    render(<ToolEditor id="1" initial={cases[0]} draft={null} publicRevision={4} published={false} posts={[{ id: "p1", title: "第一篇" }]} />);
    fireEvent.change(screen.getByLabelText("用完之後看什麼"), { target: { value: "post" } });
    expect(screen.getByLabelText("選擇文章")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => expect(screen.getByText("草稿已儲存")).toBeVisible());
    fireEvent.click(screen.getByRole("button", { name: "上架" }));
    await waitFor(() => expect(screen.getByLabelText("選擇文章")).toHaveAttribute("aria-invalid", "true"));
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
  it("代稱有用途說明，未上架不寫沒有未發布的變更", () => {
    show(cases[0]);
    expect(screen.getByLabelText("代稱")).toHaveAccessibleDescription("網址最後一段，只能用英文小寫、數字與連字號");
    expect(screen.getByText("尚未上架")).toBeVisible();
    expect(screen.queryByText("沒有未發布的變更")).not.toBeInTheDocument();
  });
  it.each([
    [true, 200],
    [false, 500],
  ])("儲存進行中按預覽，等它完成（成功：%s）", async (ok, status) => {
    let respond!: (response: Response) => void;
    vi.spyOn(globalThis, "fetch").mockReturnValueOnce(new Promise((resolve) => { respond = resolve; }));
    const tab = { location: { href: "" }, opener: {}, close: vi.fn(), document: { body: { textContent: "" } } };
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    show(cases[0], true);
    fireEvent.change(screen.getByLabelText("名稱"), { target: { value: "改名" } });
    fireEvent.click(screen.getByRole("button", { name: "儲存" }));
    fireEvent.click(screen.getByRole("button", { name: "預覽" }));
    expect(tab.location.href).toBe("");
    respond(Response.json(ok
      ? { success: true, data: { revision: 1, editorName: null, updatedAt: "2027-01-01T00:00:00Z" } }
      : { success: false, message: "儲存失敗了" }, { status }));
    if (ok) await waitFor(() => expect(tab.location.href).toBe("/admin/tools/1/preview"));
    else await waitFor(() => expect(screen.getByText("儲存沒有成功，預覽未開啟。請先處理儲存問題。")).toBeVisible());
    expect(tab.close).not.toHaveBeenCalled();
    if (!ok) expect(tab.document.body.textContent).toContain("儲存沒有成功");
    vi.restoreAllMocks();
  });
  it("有問題的欄位標示為錯誤並指向說明", async () => {
    const invalid = { ...cases[0], content: { ...cases[0].content, items: [{ id: "a", text: "好", important: false }, { id: "b", text: "【待補】", important: false }] } } as Tool;
    show(invalid);
    fireEvent.click(screen.getByRole("button", { name: "上架" }));
    const field = screen.getByLabelText("第 2 項");
    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"));
    expect(field).toHaveAccessibleDescription(/【待補】/);
    expect(screen.getByLabelText("第 1 項")).not.toHaveAttribute("aria-invalid");
  });
  it("刪除失敗時關閉確認框並顯示原因", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ success: false, message: "工具不存在" }, { status: 404 }));
    show(cases[0]);
    fireEvent.click(screen.getByRole("button", { name: "刪除" }));
    fireEvent.click(screen.getByRole("button", { name: "確認刪除" }));
    await waitFor(() => expect(screen.getByText("工具不存在")).toBeVisible());
    expect(screen.queryByRole("button", { name: "確認刪除" })).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });
  it("原本選的文章不在可選清單時明白顯示", () => {
    show({ ...cases[0], content: { ...cases[0].content, next: { type: "post", postId: "gone" } } } as Tool);
    expect(screen.getByLabelText("選擇文章")).toHaveDisplayValue("原本選的文章已下架或刪除");
  });
  it("首次上架時送出公開版本與零草稿修訂號", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { publicRevision: 5 } }), { status: 200 }));
    show(cases[0]);
    fireEvent.click(screen.getByRole("button", { name: "上架" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({ revision: 0, publicRevision: 4 });
    vi.restoreAllMocks();
  });
  it("呈現伺服器回傳的所有發布問題並移到第一欄", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: "無法上架", problems: [{ field: "items.1.text", message: "第 2 項有問題" }, { field: "summary", message: "介紹有問題" }] }), { status: 400 }));
    show(cases[0]);
    fireEvent.click(screen.getByRole("button", { name: "上架" }));
    await waitFor(() => expect(screen.getByText("第 2 項有問題")).toBeVisible());
    expect(screen.getByText("介紹有問題")).toBeVisible();
    expect(screen.getByLabelText("第 2 項")).toHaveFocus();
    vi.restoreAllMocks();
  });

  it("已上架工具儲存時帶開啟頁面讀到的公開版本", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ success: true, data: { revision: 1, editorName: null, updatedAt: "2027-01-01T00:00:00Z" } }), { status: 200 }));
    show(cases[0], true);
    fireEvent.change(screen.getByLabelText("名稱"), { target: { value: "修改名稱" } });
    fireEvent.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({ revision: 0, publicRevision: 4 });
    vi.restoreAllMocks();
  });

});
