import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { openEditor, outcomeOf } from "./tiptap-content";

const mobile = 'data-mobile-src="/api/files/m" data-mobile-width="750" data-mobile-height="1000"';
const saved = `<img src="/api/files/a" alt="圖" title="圖說文字" ${mobile}>`;
type Editor = Awaited<ReturnType<typeof openEditor>>["editor"];
/** 與點選圖片相同：編輯區取得焦點並選取節點。 */
const select = (editor: Editor, pos = 0) => {
  fireEvent.focus(editor.view.dom);
  act(() => { editor.commands.setNodeSelection(pos); });
};

describe("編輯器的圖片設定", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("手機版與圖說重新開啟、儲存清理與複製貼上後都保留", async () => {
    const { editor } = await openEditor(saved);
    const html = editor.getHTML();
    for (const part of ['data-mobile-src="/api/files/m"', 'data-mobile-width="750"', 'data-mobile-height="1000"', 'title="圖說文字"']) {
      expect(sanitizeContentByMode(html, false)).toContain(part);
    }
    expect(outcomeOf(html)).toBe("保留");

    // 複製貼上走的是序列化後再解析
    await select(editor);
    const clipboard = editor.view.serializeForClipboard(editor.state.selection.content()).dom.innerHTML;
    act(() => { editor.commands.setContent(clipboard); });
    expect(editor.getHTML()).toContain(mobile.split(" ")[0]);
    expect(editor.getHTML()).toContain('title="圖說文字"');
  });

  it("沒有設定的圖片輸出不變", async () => {
    const { editor } = await openEditor('<img src="/api/files/a" alt="圖">');
    expect(editor.getHTML()).not.toMatch(/data-mobile|title=/);
  });

  it("選取圖片後可填圖說、移除手機版；未選取時沒有面板", async () => {
    const { editor, read } = await openEditor(`<p>文</p>${saved}`);
    expect(screen.queryByRole("textbox", { name: "圖說" })).not.toBeInTheDocument();
    select(editor, 3);

    const caption = screen.getByRole("textbox", { name: "圖說" });
    expect(caption).toHaveValue("圖說文字");
    await userEvent.clear(caption);
    await userEvent.type(caption, "新的圖說");
    expect(read()).toContain('title="新的圖說"');

    expect(screen.getByRole("img", { name: "手機版圖片預覽" })).toHaveAttribute("src", "/api/files/m");
    await userEvent.click(screen.getByRole("button", { name: "移除：手機版圖片" }));
    expect(read()).not.toContain("data-mobile");
    await userEvent.clear(caption);
    expect(read()).not.toContain("title=");

    act(() => { editor.commands.setTextSelection(1); });
    expect(screen.queryByRole("textbox", { name: "圖說" })).not.toBeInTheDocument();
  });

  it("載入後已被選取的圖片，點進編輯區就顯示面板；碰過之前不顯示", async () => {
    const { editor } = await openEditor(saved);
    expect(screen.queryByRole("textbox", { name: "圖說" })).not.toBeInTheDocument();
    fireEvent.focus(editor.view.dom);
    expect(await screen.findByRole("textbox", { name: "圖說" })).toHaveValue("圖說文字");
  });

  it("量尺寸期間改選另一張同網址的圖，不寫到那張圖上", async () => {
    const pending: Array<() => void> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({
      success: true,
      data: url.includes("view=metadata")
        ? { upload: { altText: null } }
        : { items: [{ id: "n", src: "/api/files/n", originalName: "phone.png" }], page: 1, totalPages: 1 },
    })));
    vi.stubGlobal("Image", class {
      naturalWidth = 600;
      naturalHeight = 900;
      onload?: () => void;
      set src(_value: string) { pending.push(() => this.onload?.()); }
    });
    const same = '<img src="/api/files/a" alt="圖">';
    const { editor, read } = await openEditor(`${same}<p>文</p>${same}`);
    select(editor);

    await userEvent.click(screen.getByRole("button", { name: "從媒體庫選擇：手機版圖片" }));
    await userEvent.click(await screen.findByRole("button", { name: "phone.png" }));
    await waitFor(() => expect(pending).toHaveLength(1));
    select(editor, 4);
    await act(async () => pending[0]());

    expect(read()).not.toContain("data-mobile-src");
    expect(editor.getHTML()).not.toContain("data-mobile-src");
  });

  it("從媒體庫選擇手機版圖片，連同尺寸寫入目前的圖片", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({
      success: true,
      data: url.includes("view=metadata")
        ? { upload: { altText: null } }
        : { items: [{ id: "n", src: "/api/files/n", originalName: "phone.png" }], page: 1, totalPages: 1 },
    })));
    vi.stubGlobal("Image", class {
      naturalWidth = 600;
      naturalHeight = 900;
      onload?: () => void;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    });
    const { editor, read } = await openEditor('<img src="/api/files/a" alt="圖">');
    await select(editor);

    await userEvent.click(screen.getByRole("button", { name: "從媒體庫選擇：手機版圖片" }));
    await userEvent.click(await screen.findByRole("button", { name: "phone.png" }));

    await waitFor(() => expect(read()).toContain('data-mobile-src="/api/files/n"'));
    expect(read()).toContain('data-mobile-width="600"');
    expect(read()).toContain('data-mobile-height="900"');
    expect(read()).toContain('src="/api/files/a"');
  });
});
