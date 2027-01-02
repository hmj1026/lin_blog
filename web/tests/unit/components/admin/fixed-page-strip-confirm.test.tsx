/** 固定頁面在一般模式含會被剝除的格式時，送出前先確認；做法與文章一致。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { setupUser, useAutosaveClock } from "../../helpers/autosave-clock";
import { AboutEditor, CollaborationEditor } from "@/components/admin/content-editor/fixed-page-editor";
import { sitePageSchema } from "@/modules/site-pages/schema";
import type { SitePageRecord } from "@/modules/site-pages";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/admin/post-form/content-editor-field", () => ({
  ContentEditorField: ({ content, onContentChange, onModeChange }: {
    content: string; onContentChange: (value: string) => void; onModeChange: (mode: "raw") => void;
  }) => (
    <>
      <button type="button" onClick={() => onModeChange("raw")}>原始 HTML</button>
      <textarea aria-label="內文" value={content} onChange={(event) => onContentChange(event.target.value)} />
    </>
  ),
}));

const RICH = '<div style="color:red">版型</div>';
const AUTOSAVE_PASSED = 1500;
const meta = { revision: 4, editorName: "小編", updatedAt: "2026-12-31T00:00:00.000Z" };
const send = vi.fn();
const sent = (method: string) => send.mock.calls.filter(([, init]) => init.method === method);

const about = {
  aboutTitle: "標題", aboutContent: "<p>公開</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false, aboutSeoTitle: null,
  aboutSeoDescription: null, aboutHideTitle: false, aboutExcerpt: null, aboutPortrait: null, aboutPortraitAlt: null,
};
const collaboration = sitePageSchema.parse({ title: "標題", content: "<p>公開</p>" }) as SitePageRecord;

const PAGES = [
  { name: "關於我", open: () => render(<AboutEditor initial={about} draft={{ ...meta, content: about }} canPublish publicRevision={2} />) },
  { name: "合作邀約", open: () => render(<CollaborationEditor initial={collaboration} draft={{ ...meta, content: collaboration }} canPublish publicRevision={2} />) },
];

const click = (name: string) => setupUser().click(screen.getByRole("button", { name }));
const paste = (value = RICH) => fireEvent.change(screen.getByLabelText("內文"), { target: { value } });
const waitPastAutosave = () => act(() => vi.advanceTimersByTimeAsync(AUTOSAVE_PASSED));
const confirmation = () => screen.queryByRole("dialog", { name: "移除格式並儲存？" });
const answer = (name: "取消" | "移除格式並儲存") => setupUser().click(within(confirmation()!).getByRole("button", { name }));

useAutosaveClock();
beforeEach(() => {
  send.mockReset().mockImplementation(async (url: string) =>
    Response.json({ success: true, data: url.endsWith("/publish") ? { publicRevision: 3 } : { ...meta, revision: 5 } }));
  vi.stubGlobal("fetch", send);
});
afterEach(() => vi.unstubAllGlobals());

describe.each(PAGES)("$name：一般模式的內容會被剝除格式", ({ open }) => {
  it("暫停自動儲存並說明尚未儲存", async () => {
    open();
    paste();
    await waitPastAutosave();
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByText("尚未儲存")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("已暫停自動儲存");
    expect(screen.getByRole("button", { name: "發布" })).toBeDisabled();
  });

  it("編輯器提供的對齊與分隔線照常自動儲存", async () => {
    open();
    paste('<h2 style="text-align: center;">標題</h2><hr><p style="text-align: right">內文</p>');
    expect(await screen.findByText("草稿已儲存", {}, { timeout: 3000 })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("較早內容的失敗訊息不蓋過暫停說明；手動儲存被限流時不說會自動重試", async () => {
    open();
    const reject = (status: number, message: string) =>
      send.mockImplementationOnce(async () => Response.json({ success: false, message }, { status }));
    reject(500, "暫時無法寫入");
    paste("<p>一般內容</p>");
    expect(await screen.findByText("暫時無法寫入", {}, { timeout: 3000 })).toBeVisible();
    paste();
    expect(screen.getByRole("alert")).toHaveTextContent("已暫停自動儲存");

    reject(429, "Too many requests");
    await click("儲存");
    await answer("移除格式並儲存");
    expect(await screen.findByText("儲存次數過多，請稍後再試。")).toBeVisible();
  });

  it("以純文字貼入的標籤不會被移除，照常自動儲存", async () => {
    open();
    paste('<p>&lt;div style="color:red"&gt;測試&lt;/div&gt;</p>');
    expect(await screen.findByText("草稿已儲存", {}, { timeout: 3000 })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sent("PUT")).toHaveLength(1);
  });

  it.each(["儲存", "預覽", "移除格式並儲存"])("按「%s」先確認：取消不送出且保留輸入，確認後才送出", async (button) => {
    open();
    paste();
    await click(button);
    expect(send).not.toHaveBeenCalled();
    await answer("取消");
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("內文")).toHaveValue(RICH);

    await click(button);
    await answer("移除格式並儲存");
    expect(sent("PUT")).toHaveLength(1);
    expect(sent("PUT")[0][1].body).toContain("版型");
    if (button !== "預覽") return;
    expect(await screen.findByTitle("草稿預覽")).toBeInTheDocument();
    await click("關閉");
    expect(screen.getByRole("button", { name: "預覽" })).toHaveFocus();
  });

  it("「以我的內容取代」先確認，取消時不讀取也不覆寫對方的草稿", async () => {
    open();
    paste();
    send.mockImplementationOnce(async () => Response.json({ success: false, message: "草稿已被其他人修改" }, { status: 412 }));
    await click("儲存");
    await answer("移除格式並儲存");
    await screen.findByRole("button", { name: "以我的內容取代" });
    send.mockClear();

    await click("以我的內容取代");
    await click("確認取代");
    await answer("取消");
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByLabelText("內文")).toHaveValue(RICH);

    await click("以我的內容取代");
    await click("確認取代");
    await answer("移除格式並儲存");
    expect(await screen.findByText("草稿已儲存")).toBeVisible();
    expect(sent("PUT")).toHaveLength(1);
  });

  it("發布先確認，取消時不發布", async () => {
    open();
    paste();
    await click("儲存");
    await answer("移除格式並儲存");
    await screen.findByText("草稿已儲存");

    await click("發布");
    await answer("取消");
    expect(sent("POST")).toHaveLength(0);
    expect(screen.getByLabelText("內文")).toHaveValue(RICH);

    await click("發布");
    await answer("移除格式並儲存");
    expect(await screen.findByText("已發布")).toBeVisible();
    expect(sent("POST")).toHaveLength(1);
  });

  it("原始 HTML 模式照常自動儲存，不詢問", async () => {
    open();
    await click("原始 HTML");
    paste();
    expect(await screen.findByText("草稿已儲存", {}, { timeout: 3000 })).toBeVisible();
    expect(confirmation()).toBeNull();
    expect(sent("PUT")).toHaveLength(1);
  });
});
