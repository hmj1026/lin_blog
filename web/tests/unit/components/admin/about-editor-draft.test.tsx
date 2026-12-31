import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AboutEditor } from "@/components/admin/content-editor/fixed-page-editor";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/admin/post-form/content-editor-field", () => ({
  ContentEditorField: ({ authoringMode, content, onContentChange, onModeChange }: {
    authoringMode: "visual" | "raw"; content: string; onContentChange: (value: string) => void; onModeChange: (mode: "visual" | "raw") => void;
  }) => (
    <div>
      <button type="button" onClick={() => onModeChange(authoringMode === "raw" ? "visual" : "raw")}>切換模式</button>
      <textarea aria-label={authoringMode === "raw" ? "原始 HTML" : "視覺編輯器"} value={content} onChange={(event) => onContentChange(event.target.value)} />
    </div>
  ),
}));

afterEach(() => vi.unstubAllGlobals());

const AUTOSAVE = { timeout: 3000 };
const published = { aboutTitle: "公開標題", aboutContent: "<p>公開</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false };
const saved = () => Response.json({ success: true, data: { revision: 1, editorName: "小編", updatedAt: "2026-12-24T00:00:00.000Z" } });
const noSeo = { aboutSeoTitle: null, aboutSeoDescription: null, aboutHideTitle: false };

function setup({ initial = { ...published, ...noSeo } as object, draft = null as null | typeof published, canPublish = true } = {}) {
  const send = vi.fn().mockImplementation(async () => saved());
  vi.stubGlobal("fetch", send);
  render(<AboutEditor initial={initial as never} canPublish={canPublish} publicRevision={2}
    draft={draft && { content: draft as never, revision: 4, editorName: "阿明", updatedAt: new Date() }} />);
  return { send, user: userEvent.setup() };
}
const contentOf = (send: ReturnType<typeof setup>["send"], call = 0) => JSON.parse(send.mock.calls[call][1].body).content;

describe("關於我草稿編輯", () => {
  it.each(["視覺編輯器", "原始 HTML"])("%s模式的內容自動儲存到草稿", async (mode) => {
    const raw = mode === "原始 HTML";
    const { send, user } = setup({ draft: { ...published, aboutAllowRawHtml: raw } });
    const editor = screen.getByRole("textbox", { name: mode });
    await user.clear(editor);
    await user.type(editor, "<p>新內容</p>");
    await user.type(screen.getByLabelText("標題"), "二");

    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(send.mock.calls[0][0]).toBe("/api/page-drafts/about");
    expect(contentOf(send)).toEqual({
      aboutTitle: "公開標題二", aboutContent: "<p>新內容</p>", aboutAllowRawHtml: raw, aboutShowRawHtmlToc: false, ...noSeo,
    });
    expect(editor).toHaveValue("<p>新內容</p>");
  });

  it("切換模式保留內容並儲存所選模式", async () => {
    const { send, user } = setup();
    await user.click(screen.getByRole("button", { name: "切換模式" }));
    expect(screen.getByRole("textbox", { name: "原始 HTML" })).toHaveValue("<p>公開</p>");
    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(contentOf(send)).toMatchObject({ aboutAllowRawHtml: true });
  });

  it("他人已修改時，載入最新草稿須先確認，取消後輸入仍在", async () => {
    const { send, user } = setup();
    send.mockImplementation(async () => Response.json({ success: false, message: "草稿已被其他人修改" }, { status: 412 }));
    await user.type(screen.getByLabelText("標題"), "二");
    await user.click(await screen.findByRole("button", { name: "載入最新草稿" }, AUTOSAVE));
    expect(screen.getByRole("dialog", { name: "尚有未儲存變更" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.getByLabelText("標題")).toHaveValue("公開標題二");
  });

  it("只有草稿權限時沒有發布按鈕，並說明需由管理者發布", () => {
    setup({ canPublish: false });
    expect(screen.queryByRole("button", { name: "發布" })).toBeNull();
    expect(screen.getByText("發布需由管理者執行。")).toBeVisible();
  });

  it("按「儲存」立即送出；沒有修改時不建立草稿", async () => {
    const { send, user } = setup();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    expect(send).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("標題"), { target: { value: "新標題" } });
    fireEvent.click(screen.getByRole("button", { name: "儲存" }));
    // 不等自動儲存的延遲
    expect(send).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("草稿已儲存")).toBeVisible();
  });

  it("按「預覽」先送出未儲存的修改再開啟，可切換桌機與手機，關閉後焦點回到按鈕", async () => {
    const { send, user } = setup();
    expect(screen.queryByTitle("草稿預覽")).toBeNull();
    fireEvent.change(screen.getByLabelText("標題"), { target: { value: "新標題" } });
    const open = screen.getByRole("button", { name: "預覽" });
    await user.click(open);

    expect(send).toHaveBeenCalledTimes(1);
    const dialog = within(screen.getByRole("dialog", { name: "預覽：關於我" }));
    expect(dialog.getByTitle("草稿預覽")).toHaveAttribute("src", "/admin/preview/about");
    await user.click(dialog.getByRole("button", { name: "手機" }));
    expect(dialog.getByTitle("草稿預覽")).toHaveStyle({ width: "390px" });

    await user.click(dialog.getByRole("button", { name: "關閉" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(open).toHaveFocus();
    expect(screen.getByLabelText("標題")).toHaveValue("新標題");
  });

  it("儲存失敗時，預覽說明顯示的是上次儲存的內容", async () => {
    const { send, user } = setup();
    send.mockImplementation(async () => Response.json({ success: false, message: "儲存失敗了" }, { status: 500 }));
    fireEvent.change(screen.getByLabelText("標題"), { target: { value: "新標題" } });
    await user.click(screen.getByRole("button", { name: "預覽" }));

    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("預覽顯示上次儲存的內容");
  });
});

describe("關於我的 SEO 與標題區欄位", () => {
  const seoPublished = { ...published, aboutSeoTitle: "公開 SEO", aboutSeoDescription: "公開說明", aboutHideTitle: false };

  it("輸入後自動儲存到草稿，空白視為未填", async () => {
    const { send, user } = setup({ initial: seoPublished });
    await user.clear(screen.getByLabelText("SEO 標題"));
    await user.type(screen.getByLabelText("SEO 標題"), "新的搜尋標題");
    await user.clear(screen.getByLabelText("SEO 說明"));
    await user.click(screen.getByRole("checkbox", { name: "隱藏頁面標題區" }));

    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(contentOf(send, send.mock.calls.length - 1)).toMatchObject({
      aboutSeoTitle: "新的搜尋標題", aboutSeoDescription: null, aboutHideTitle: true,
    });
  });

  it("欄位帶字數上限", () => {
    setup();
    expect(screen.getByLabelText("SEO 標題")).toHaveAttribute("maxLength", "100");
    expect(screen.getByLabelText("SEO 說明")).toHaveAttribute("maxLength", "300");
  });

  it("舊草稿沒有新欄位時顯示目前公開的值，不視為變更", () => {
    const { send } = setup({ initial: { ...seoPublished, aboutHideTitle: true }, draft: published });
    expect(screen.getByLabelText("SEO 標題")).toHaveValue("公開 SEO");
    expect(screen.getByLabelText("SEO 說明")).toHaveValue("公開說明");
    expect(screen.getByRole("checkbox", { name: "隱藏頁面標題區" })).toBeChecked();
    expect(screen.getByText("草稿已儲存")).toBeVisible();
    expect(send).not.toHaveBeenCalled();
  });

  it("儲存被拒絕時顯示原因、保留輸入，且不可發布", async () => {
    const { send, user } = setup();
    send.mockImplementation(async () => Response.json({ success: false, message: "SEO 標題最多 100 字" }, { status: 400 }));
    await user.type(screen.getByLabelText("SEO 標題"), "甲");

    expect(await screen.findByText("SEO 標題最多 100 字", {}, AUTOSAVE)).toBeVisible();
    expect(screen.getByLabelText("SEO 標題")).toHaveValue("甲");
    expect(screen.getByRole("button", { name: "發布" })).toBeDisabled();
  });

  it("草稿儲存後可以發布", async () => {
    const { send, user } = setup();
    await user.click(screen.getByRole("checkbox", { name: "隱藏頁面標題區" }));
    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    send.mockImplementation(async () => Response.json({ success: true, data: { publicRevision: 3 } }));

    await user.click(screen.getByRole("button", { name: "發布" }));

    await waitFor(() => expect(screen.getByText("已發布")).toHaveFocus());
    expect(send.mock.calls.at(-1)![0]).toBe("/api/page-drafts/about/publish");
  });
});
