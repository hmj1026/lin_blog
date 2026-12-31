/** 以真正的編輯器產生內容，並判斷儲存後的結果。 */
import { render, waitFor } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { TiptapEditor } from "@/components/admin/tiptap-editor";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { sanitizeContentByMode } from "@/lib/content-pipeline";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";

export async function openEditor(value = "<p>內容</p>") {
  let html = "";
  const { container } = render(
    <UploadPermissionProvider canUpload><TiptapEditor value={value} onChange={(next) => { html = next; }} /></UploadPermissionProvider>,
  );
  const editor = await waitFor(() => {
    const dom = container.querySelector(".ProseMirror") as (HTMLElement & { editor?: Editor }) | null;
    if (!dom?.editor) throw new Error("編輯器尚未建立");
    return dom.editor;
  });
  return { editor, read: () => html };
}

/** 比對用的 DOM；忽略樣式寫法，以及由清理器統一的連結 rel 與圖片編輯器自用的屬性。 */
function normalize(html: string) {
  const root = document.createElement("div");
  root.innerHTML = html;
  for (const element of root.querySelectorAll<HTMLElement>("*")) {
    if (element.hasAttribute("style")) element.setAttribute("style", element.style.cssText);
    if (element.localName === "a") element.removeAttribute("rel");
    if (element.localName === "img") for (const name of ["containerstyle", "wrapperstyle"]) element.removeAttribute(name);
    for (const { name, value } of [...element.attributes].sort((a, b) => a.name.localeCompare(b.name))) {
      element.removeAttribute(name);
      element.setAttribute(name, value);
    }
  }
  return root.innerHTML;
}

/** 內容儲存後的結果：完整保留、暫停自動儲存並警告，或沒有提示就遺失。 */
export function outcomeOf(html: string): "保留" | "警告" | "默默遺失" {
  if (detectStrippedRichHtml(html)) return "警告";
  return normalize(sanitizeContentByMode(html, false)) === normalize(html) ? "保留" : "默默遺失";
}
