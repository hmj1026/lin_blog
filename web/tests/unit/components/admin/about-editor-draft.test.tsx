import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupUser, useAutosaveClock } from "../../helpers/autosave-clock";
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

vi.mock("@/components/admin/media-picker", () => ({
  MediaPicker: ({ label, onSelect }: { label: string; onSelect: (image: { src: string; alt: string }) => void }) => (
    <button type="button" onClick={() => onSelect({ src: "/api/files/me", alt: "媒體庫的說明" })}>從媒體庫選擇{label}</button>
  ),
}));

useAutosaveClock();
afterEach(() => vi.unstubAllGlobals());

const AUTOSAVE = { timeout: 3000 };
const published = { aboutTitle: "公開標題", aboutContent: "<p>公開</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false };
const saved = () => Response.json({ success: true, data: { revision: 1, editorName: "小編", updatedAt: "2026-12-24T00:00:00.000Z" } });
const noSeo = {
  aboutSeoTitle: null, aboutSeoDescription: null, aboutHideTitle: false, aboutExcerpt: null, aboutPortrait: null, aboutPortraitAlt: null,
};

function setup({ initial = { ...published, ...noSeo } as object, draft = null as null | typeof published, canPublish = true } = {}) {
  const send = vi.fn().mockImplementation(async () => saved());
  vi.stubGlobal("fetch", send);
  render(<AboutEditor initial={initial as never} canPublish={canPublish} publicRevision={2}
    draft={draft && { content: draft as never, revision: 4, editorName: "阿明", updatedAt: new Date() }} />);
  return { send, user: setupUser() };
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
    expect(screen.getByRole("dialog", { name: "載入最新草稿" })).toBeVisible();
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

  it("搜尋文字改變時，發布前列出舊值與新值", async () => {
    const { send, user } = setup({ initial: { ...noSeo, ...seoPublished }, draft: { ...seoPublished, aboutSeoTitle: "新 SEO" } as never });
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("SEO 標題：「公開 SEO」改為「新 SEO」");
    expect(screen.getByRole("dialog")).not.toHaveTextContent("其他修改");
    expect(send).not.toHaveBeenCalled();
  });

  it("確認框同時列出其他會變更的欄位", async () => {
    const changed = {
      ...seoPublished, aboutSeoTitle: "新 SEO", aboutTitle: "新標題", aboutContent: "<p>新</p>", aboutExcerpt: "摘要",
      aboutPortrait: "/api/files/new", aboutPortraitAlt: "站長", aboutHideTitle: true,
    };
    const { user } = setup({ initial: { ...noSeo, ...seoPublished }, draft: changed as never });
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("其他修改：標題、摘要、內文、人物圖片、人物圖片替代文字、隱藏頁面標題區");
  });
});

describe("關於我的摘要與人物圖片", () => {
  const intro = { aboutExcerpt: "公開摘要", aboutPortrait: "/api/files/old", aboutPortraitAlt: "站長" };
  const alt = () => screen.getByLabelText("人物圖片替代文字");

  it("輸入摘要、選圖後存進草稿，帶入媒體庫的替代文字並顯示預覽", async () => {
    const { send, user } = setup();
    expect(screen.getByLabelText("摘要")).toHaveAttribute("maxLength", "300");
    expect(alt()).toHaveAttribute("maxLength", "120");
    expect(screen.queryByRole("button", { name: "移除人物圖片" })).toBeNull();
    fireEvent.change(screen.getByLabelText("摘要"), { target: { value: "第一行\n第二行" } });
    await user.click(screen.getByRole("button", { name: "從媒體庫選擇人物圖片" }));

    expect(alt()).toHaveValue("媒體庫的說明");
    expect(screen.getByRole("img", { name: "人物圖片預覽" })).toHaveAttribute("src", "/api/files/me");
    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(contentOf(send, send.mock.calls.length - 1)).toMatchObject({
      aboutExcerpt: "第一行\n第二行", aboutPortrait: "/api/files/me", aboutPortraitAlt: "媒體庫的說明",
    });
  });

  it("沒有媒體庫權限且尚無圖片時說明原因", () => {
    setup();
    expect(screen.getByText("選擇圖片需要媒體庫權限。")).toBeVisible();
  });

  it("移除圖片時一併清掉替代文字",async () => {
    const { send, user } = setup({ initial: { ...published, ...noSeo, ...intro } });
    await user.click(screen.getByRole("button", { name: "移除人物圖片" }));
    expect(screen.queryByRole("img", { name: "人物圖片預覽" })).toBeNull();
    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(contentOf(send)).toMatchObject({ aboutExcerpt: "公開摘要", aboutPortrait: null, aboutPortraitAlt: null });
  });

  it("有圖缺替代文字時可存草稿；按發布才指出欄位並移動焦點，補上後可發布", async () => {
    const { send, user } = setup({ initial: { ...published, ...noSeo, ...intro } });
    await user.clear(alt());
    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(contentOf(send)).toMatchObject({ aboutPortrait: "/api/files/old", aboutPortraitAlt: null });
    expect(alt()).not.toHaveAttribute("aria-invalid", "true");

    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(alt()).toHaveFocus();
    expect(alt()).toHaveAttribute("aria-invalid", "true");
    expect(alt()).toHaveAccessibleDescription(/填寫替代文字/);
    expect(send).toHaveBeenCalledTimes(1);

    await user.type(alt(), "站長的照片");
    expect(alt()).not.toHaveAttribute("aria-invalid", "true");
    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    send.mockImplementation(async () => Response.json({ success: true, data: { publicRevision: 3 } }));
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(await screen.findByText("已發布")).toBeVisible();
  });

  it("較早的草稿沒有這三個欄位時顯示公開的值，儲存時不清空", async () => {
    const { send } = setup({ initial: { ...published, ...noSeo, ...intro }, draft: published });
    expect(screen.getByLabelText("摘要")).toHaveValue("公開摘要");
    fireEvent.change(screen.getByLabelText("標題"), { target: { value: "新標題" } });
    expect(await screen.findByText("尚未儲存")).toBeVisible();
    await waitFor(() => expect(send).toHaveBeenCalled(), AUTOSAVE);
    expect(contentOf(send)).toMatchObject({ aboutTitle: "新標題", ...intro });
  });
});
