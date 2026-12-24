import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AboutEditorForm } from "@/components/admin/about-editor-form";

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

function setup({ draft = null as null | typeof published, canPublish = true } = {}) {
  const send = vi.fn().mockImplementation(async () => saved());
  vi.stubGlobal("fetch", send);
  render(<AboutEditorForm initial={published} canPublish={canPublish} publicRevision={2}
    draft={draft && { content: draft, revision: 4, editorName: "阿明", updatedAt: new Date() }} />);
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
      aboutTitle: "公開標題二", aboutContent: "<p>新內容</p>", aboutAllowRawHtml: raw, aboutShowRawHtmlToc: false,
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

  it("只有草稿權限時沒有發布按鈕，並說明需由管理者發布", () => {
    setup({ canPublish: false });
    expect(screen.queryByRole("button", { name: "發布" })).toBeNull();
    expect(screen.getByText("發布需由管理者執行。")).toBeVisible();
  });

  it("顯示預覽與變更紀錄", () => {
    setup();
    expect(screen.getByTitle("草稿預覽")).toHaveAttribute("src", "/admin/preview/about");
    expect(screen.getByRole("button", { name: "關於我 變更紀錄" })).toBeVisible();
  });
});
