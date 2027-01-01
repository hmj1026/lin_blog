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

// jsdom 沒有文字的版面方法；插入後捲到游標時會用到
for (const prototype of [Text.prototype, Range.prototype]) {
  Object.assign(prototype, { getClientRects: () => [], getBoundingClientRect: () => new DOMRect() });
}
const stubLibrary = () => vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({
  success: true,
  data: url.includes("view=metadata")
    ? { upload: { altText: null } }
    : { items: [{ id: "n", src: "/api/files/n", originalName: "photo.png" }], page: 1, totalPages: 1 },
})));
async function insertFromLibrary() {
  await userEvent.click(screen.getByRole("button", { name: "從媒體庫選擇內文圖片" }));
  await userEvent.click(await screen.findByRole("button", { name: "photo.png" }));
  await userEvent.click(await screen.findByRole("button", { name: "插入到內容" }));
}
/** 各區塊依序的內容：圖片列網址，文字區塊列文字。 */
const blocks = (editor: Editor) =>
  Array.from({ length: editor.state.doc.childCount }, (_, index) => editor.state.doc.child(index))
    .map((node) => (node.attrs.src as string | undefined) ?? node.textContent);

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

  it("移除手機版後焦點留在面板內", async () => {
    const { editor } = await openEditor(saved);
    select(editor);

    await userEvent.click(screen.getByRole("button", { name: "移除：手機版圖片" }));

    expect(screen.getByRole("group", { name: "圖片設定" })).toContainElement(document.activeElement as HTMLElement);
  });

  it.each([
    ["空白段落", "<p>AAA</p><p></p>", 6, 1, ["AAA", "/api/files/n", "X"]],
    ["連續兩張", "<p>AAA</p><p></p>", 6, 2, ["AAA", "/api/files/n", "/api/files/n", "X"]],
    ["段落中間", "<p>AAABBB</p>", 4, 1, ["AAA", "/api/files/n", "XBBB"]],
    ["段落開頭", "<p>AAA</p>", 1, 1, ["/api/files/n", "XAAA"]],
    ["段落結尾且後面還有段落", "<p>AAA</p><p>CCC</p>", 4, 1, ["AAA", "/api/files/n", "X", "CCC"]],
    ["段落結尾且後面是標題", "<p>AAA</p><h2>CCC</h2>", 4, 2, ["AAA", "/api/files/n", "/api/files/n", "X", "CCC", ""]],
    ["程式碼區塊結尾", "<pre><code>abc</code></pre>", 4, 1, ["abc", "/api/files/n", "X"]],
    ["程式碼區塊結尾且後面有段落", "<pre><code>abc</code></pre><p>CCC</p>", 4, 1, ["abc", "/api/files/n", "X", "CCC"]],
  ])("插入圖片後直接打字不蓋掉圖片：%s",async (_name, value, caret, times, expected) => {
    stubLibrary();
    const { editor } = await openEditor(value);
    act(() => { editor.commands.setTextSelection(caret); });

    for (let count = 0; count < times; count++) await insertFromLibrary();
    act(() => { editor.commands.insertContent("X"); });

    expect(blocks(editor)).toEqual(expected);
  });

  it("圖片被選取時插入另一張，原圖保留", async () => {
    stubLibrary();
    const { editor } = await openEditor('<img src="/api/files/a" alt="圖"><p>CCC</p>');
    select(editor);

    await insertFromLibrary();
    act(() => { editor.commands.insertContent("X"); });

    expect(blocks(editor)).toEqual(["/api/files/a", "/api/files/n", "X", "CCC"]);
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
