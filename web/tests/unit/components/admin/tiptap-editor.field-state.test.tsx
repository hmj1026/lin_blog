import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TiptapEditor } from "@/components/admin/tiptap-editor";

it("驗證狀態設在可編輯區與原始碼文字框，清除後移除", async () => {
  const props = { value: "<p>內文</p>", onChange: vi.fn(), id: "post-content" };
  const { rerender } = render(<TiptapEditor {...props} invalid describedBy="post-content-error" />);

  const editable = await screen.findByLabelText("文章內容編輯器");
  expect(editable).toHaveAttribute("id", "post-content");
  expect(editable).toHaveAttribute("aria-invalid", "true");
  expect(editable).toHaveAttribute("aria-describedby", "post-content-error");

  await userEvent.click(screen.getByRole("button", { name: "視覺內容原始碼" }));
  const source = screen.getByLabelText("文章內容 HTML 原始碼");
  expect(source).toHaveAttribute("id", "post-content");
  expect(source).toHaveAttribute("aria-invalid", "true");
  expect(source).toHaveAttribute("aria-describedby", "post-content-error");

  await userEvent.click(screen.getByRole("button", { name: "視覺內容原始碼" }));
  rerender(<TiptapEditor {...props} />);
  const restored = screen.getByLabelText("文章內容編輯器");
  expect(restored).not.toHaveAttribute("aria-invalid");
  expect(restored).not.toHaveAttribute("aria-describedby");
});
