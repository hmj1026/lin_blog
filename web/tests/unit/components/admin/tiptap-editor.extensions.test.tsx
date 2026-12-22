import { afterEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { TiptapEditor } from "@/components/admin/tiptap-editor";

/** 以真正的 Tiptap 掛載編輯器，取得它建立的 editor 實例。 */
async function renderEditor(value: string) {
  const { container } = render(<TiptapEditor value={value} onChange={() => {}} />);
  return waitFor(() => {
    const dom = container.querySelector(".ProseMirror") as (HTMLElement & { editor?: Editor }) | null;
    if (!dom?.editor) throw new Error("編輯器尚未建立");
    return dom.editor;
  });
}

describe("TiptapEditor 的 extension 組合", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("不重複註冊 extension", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await renderEditor("<p>內容</p>");
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining("Duplicate extension names"));
  });

  it("連結只有一份設定，且沿用編輯器的連結選項", async () => {
    const editor = await renderEditor("<p>內容</p>");
    const links = editor.extensionManager.extensions.filter((extension) => extension.name === "link");
    expect(links.map(({ options }) => [options.openOnClick, options.autolink, options.linkOnPaste])).toEqual([
      [false, true, true],
    ]);
  });

  it("連結、底線與其他格式的儲存 HTML 維持不變", async () => {
    const editor = await renderEditor(
      '<h2 style="text-align: center">標題</h2><p><strong><u><a href="https://example.com/a">連結</a></u></strong> <u>底線</u> <em><s>刪除</s></em></p>',
    );
    expect(editor.getHTML()).toBe(
      '<h2 style="text-align: center;">標題</h2><p><a target="_blank" rel="noopener noreferrer nofollow" href="https://example.com/a"><strong><u>連結</u></strong></a> <u>底線</u> <em><s>刪除</s></em></p>',
    );
  });
});
