/** 編輯器工具列每個按鈕產生的內容，儲存後都要保留。新增按鈕會自動納入，漏了同步清理規則時失敗。 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { openEditor, outcomeOf } from "./tiptap-content";

vi.mock("@/components/admin/media-picker", () => ({
  MediaPicker: ({ onSelect }: { onSelect: (image: { src: string; alt: string }) => void }) => (
    <button type="button" onClick={() => onSelect({ src: "/api/files/a", alt: "圖說" })}>從媒體庫選擇</button>
  ),
}));

/** 不直接產生內容：原始碼切換檢視；上傳圖片與從媒體庫選擇共用同一個插入指令。 */
const WITHOUT_CONTENT = ["視覺內容原始碼", "插入圖片"];

/** 按鈕應產生的 HTML 片段；避免按鈕接錯指令或互換後仍通過清理檢查。 */
const EXPECTED_FRAGMENTS: Record<string, string> = {
  粗體: "<strong>",
  H2: "<h2",
  底線: "<u>",
  刪除線: "<s>",
  置中: "text-align: center",
  分隔線: "<hr>",
  連結: 'href="https://example.com/a"',
};

beforeEach(() => vi.stubGlobal("prompt", () => "https://example.com/a"));
afterEach(() => vi.unstubAllGlobals());

it("每個按鈕產生的內容經清理後不變，也不警告", async () => {
  await openEditor();
  const names = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent!)
    .filter((name) => !WITHOUT_CONTENT.includes(name));
  cleanup();
  expect(names).toEqual(
    expect.arrayContaining(["粗體", "H2", "底線", "刪除線", "連結", "靠左", "置中", "靠右", "分隔線", "從媒體庫選擇"]),
  );

  for (const name of names) {
    const { editor, read } = await openEditor();
    editor.commands.selectAll();
    fireEvent.click(screen.getByRole("button", { name }));
    if (name === "從媒體庫選擇") fireEvent.click(screen.getByRole("button", { name: "插入到內容" }));
    const html = read();
    expect(["", "<p>內容</p>"], `「${name}」沒有改變內容`).not.toContain(html);
    if (name in EXPECTED_FRAGMENTS) {
      expect(html, `「${name}」的內容：${html}`).toContain(EXPECTED_FRAGMENTS[name]);
    }
    expect(outcomeOf(html), `「${name}」的內容：${html}`).toBe("保留");
    cleanup();
  }
});
