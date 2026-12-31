/** 編輯器工具列每個按鈕產生的內容，儲存後都要保留。新增按鈕會自動納入，漏了同步清理規則時失敗。 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { TiptapEditor } from "@/components/admin/tiptap-editor";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";

vi.mock("@/components/admin/media-picker", () => ({
  MediaPicker: ({ onSelect }: { onSelect: (image: { src: string; alt: string }) => void }) => (
    <button type="button" onClick={() => onSelect({ src: "/api/files/a", alt: "圖說" })}>從媒體庫選擇</button>
  ),
}));

/** 不直接產生內容：原始碼切換檢視；上傳圖片與從媒體庫選擇共用同一個插入指令。 */
const WITHOUT_CONTENT = ["視覺內容原始碼", "插入圖片"];

beforeEach(() => vi.stubGlobal("prompt", () => "https://example.com/a"));
afterEach(() => vi.unstubAllGlobals());

async function openEditor() {
  let html = "";
  const { container } = render(
    <UploadPermissionProvider canUpload><TiptapEditor value="<p>內容</p>" onChange={(value) => { html = value; }} /></UploadPermissionProvider>,
  );
  const editor = await waitFor(() => {
    const dom = container.querySelector(".ProseMirror") as (HTMLElement & { editor?: Editor }) | null;
    if (!dom?.editor) throw new Error("編輯器尚未建立");
    return dom.editor;
  });
  editor.commands.selectAll();
  return { read: () => html, names: () => screen.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent!) };
}

/** 比對用的 DOM；忽略樣式寫法，以及不影響內容的連結 rel 與圖片編輯器自用的 wrapperstyle。 */
function normalize(html: string) {
  const root = document.createElement("div");
  root.innerHTML = html;
  for (const element of root.querySelectorAll<HTMLElement>("*")) {
    if (element.hasAttribute("style")) element.setAttribute("style", element.style.cssText);
    if (element.localName === "a") element.removeAttribute("rel");
    if (element.localName === "img") element.removeAttribute("wrapperstyle");
    for (const { name, value } of [...element.attributes].sort((a, b) => a.name.localeCompare(b.name))) {
      element.removeAttribute(name);
      element.setAttribute(name, value);
    }
  }
  return root.innerHTML;
}

it("每個按鈕產生的內容經清理後不變，也不警告", async () => {
  const names = (await openEditor()).names().filter((name) => !WITHOUT_CONTENT.includes(name));
  cleanup();
  expect(names).toEqual(expect.arrayContaining(["粗體", "連結", "靠左", "置中", "靠右", "分隔線", "從媒體庫選擇"]));

  for (const name of names) {
    const { read } = await openEditor();
    fireEvent.click(screen.getByRole("button", { name }));
    if (name === "從媒體庫選擇") fireEvent.click(screen.getByRole("button", { name: "插入到內容" }));
    const html = read();
    expect(html, `「${name}」沒有產生內容`).not.toBe("");
    expect(html, `「${name}」沒有改變內容`).not.toBe("<p>內容</p>");
    expect(normalize(sanitizeContentByMode(html, false)), `「${name}」的內容儲存後改變`).toBe(normalize(html));
    expect(detectStrippedRichHtml(html), `「${name}」的內容觸發警告`).toBe(false);
    cleanup();
  }
});
