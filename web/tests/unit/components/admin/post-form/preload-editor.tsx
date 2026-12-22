/**
 * 編輯器以 `next/dynamic` 延遲載入，同一測試檔的第一次渲染只會看到載入中畫面。
 * 先渲染一次並等編輯器出現，讓各測試不必依賴執行順序。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { AdminPostForm } from "@/components/admin/post-form";
import { mockInitial } from "./fixtures";

export async function preloadEditor() {
  render(<AdminPostForm mode="create" initial={mockInitial} categories={[]} tags={[]} />);
  await screen.findByTestId("tiptap-editor");
  cleanup();
}
