import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { preloadEditor } from "./preload-editor";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminPostForm } from "@/components/admin/post-form";
import { fetchMock, mockCategories, mockInitial, mockTags } from "./fixtures";

vi.mock("next/navigation", async () => (await import("./mocks")).navigationMock);
vi.mock("@/components/admin/tiptap-editor", async () => (await import("./mocks")).tiptapEditorMock);
vi.mock("@/components/admin/post-form/cover-uploader", async () => (await import("./mocks")).coverUploaderMock);
vi.mock("@/components/admin/post-form/preview-modal", async () => (await import("./mocks")).previewModalMock);

describe("AdminPostForm", () => {
  beforeAll(preloadEditor);

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
  });

  it("toggles to a raw HTML textarea and shows the risk warning", async () => {
    render(
      <AdminPostForm
        mode="create"
        initial={mockInitial}
        categories={mockCategories as any}
        tags={mockTags as any}
      />
    );
    // 預設為 TipTap 編輯器
    expect(screen.getByTestId("tiptap-editor")).toBeInTheDocument();
    expect(screen.queryByTestId("raw-html-editor")).not.toBeInTheDocument();

    // 開啟原始 HTML 模式（透過互斥的模式選擇器）
    await userEvent.click(screen.getByRole("radio", { name: "原始 HTML" }));

    expect(screen.getByTestId("raw-html-editor")).toBeInTheDocument();
    expect(screen.queryByTestId("tiptap-editor")).not.toBeInTheDocument();
    // 顯示風險提示（以隔離 iframe 相關文字判定，避免與開關標籤文字衝突）
    expect(screen.getByText(/隔離 iframe/)).toBeInTheDocument();
  });

  it("shows amber warning banner + switch button when normal mode content has rich HTML", async () => {
    render(
      <AdminPostForm
        mode="create"
        initial={mockInitial}
        categories={mockCategories as any}
        tags={mockTags as any}
      />
    );

    await userEvent.type(
      screen.getByTestId("tiptap-editor"),
      '<div style="color:red">x</div>'
    );

    expect(screen.getByTestId("rich-html-warning")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "切換為原始 HTML 模式" })
    ).toBeInTheDocument();
  });

  it("does not show the banner for pure WYSIWYG content", async () => {
    render(
      <AdminPostForm
        mode="create"
        initial={mockInitial}
        categories={mockCategories as any}
        tags={mockTags as any}
      />
    );

    await userEvent.type(screen.getByTestId("tiptap-editor"), "<p>hello</p>");

    expect(screen.queryByTestId("rich-html-warning")).not.toBeInTheDocument();
  });

  it("clicking the switch button turns on raw HTML mode", async () => {
    render(
      <AdminPostForm
        mode="create"
        initial={mockInitial}
        categories={mockCategories as any}
        tags={mockTags as any}
      />
    );

    await userEvent.type(
      screen.getByTestId("tiptap-editor"),
      '<div style="color:red">x</div>'
    );

    expect(screen.getByTestId("rich-html-warning")).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "切換為原始 HTML 模式" })
    );

    expect(screen.getByTestId("raw-html-editor")).toBeInTheDocument();
  });

  it("一般模式送出富文字時要求確認，取消後不儲存", async () => {
    render(
      <AdminPostForm
        mode="create"
        initial={mockInitial}
        categories={mockCategories as any}
        tags={mockTags as any}
      />
    );

    await userEvent.type(screen.getByLabelText("標題"), "My Title");
    await userEvent.type(screen.getByLabelText("摘要"), "My Excerpt");
    await userEvent.type(
      screen.getByTestId("tiptap-editor"),
      '<div style="color:red">x</div>'
    );

    const saveButton = screen.getByRole("button", { name: "儲存" });
    await waitFor(() => {
      expect(saveButton).toBeEnabled();
    });
    await userEvent.click(saveButton);

    const dialog = screen.getByRole("dialog", { name: "以一般模式儲存？" });
    expect(dialog).toHaveTextContent("一般模式將不可逆地剝除區塊結構與 inline 樣式");
    expect(fetchMock.mock.calls.filter(([url]) => !url.startsWith("/api/posts/slug-suggestion?"))).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "取消" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => !url.startsWith("/api/posts/slug-suggestion?"))).toEqual([]);
    expect(screen.getByTestId("tiptap-editor")).toHaveValue('<div style="color:red">x</div>');
  });

  describe("authoring mode selector (4.1)", () => {
    it("renders mutually exclusive visual/raw options where selecting one deselects the other", async () => {
      render(
        <AdminPostForm
          mode="create"
          initial={mockInitial}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      const visualOption = screen.getByRole("radio", { name: "視覺編輯器" });
      const rawOption = screen.getByRole("radio", { name: "原始 HTML" });

      expect(visualOption).toBeChecked();
      expect(rawOption).not.toBeChecked();

      await userEvent.click(rawOption);

      expect(rawOption).toBeChecked();
      expect(visualOption).not.toBeChecked();
    });

    it("each mode option has a visible text label and a hit target at least 44px tall", () => {
      render(
        <AdminPostForm
          mode="create"
          initial={mockInitial}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      const visualLabel = screen.getByText("視覺編輯器").closest("label");
      const rawLabel = screen.getByText("原始 HTML").closest("label");
      expect(visualLabel?.className).toMatch(/min-h-\[44px\]/);
      expect(rawLabel?.className).toMatch(/min-h-\[44px\]/);
    });

    it("both mode options are keyboard-focusable and arrow-key navigable within the radiogroup", async () => {
      render(
        <AdminPostForm
          mode="create"
          initial={mockInitial}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      const visualOption = screen.getByRole("radio", { name: "視覺編輯器" });
      const rawOption = screen.getByRole("radio", { name: "原始 HTML" });

      visualOption.focus();
      expect(document.activeElement).toBe(visualOption);

      await userEvent.keyboard("{ArrowRight}");
      expect(document.activeElement).toBe(rawOption);
      expect(rawOption).toBeChecked();
    });
  });

  describe("raw HTML TOC control (4.4/4.5)", () => {
    it("hides the TOC control in visual mode and defaults it off for a new post", async () => {
      render(
        <AdminPostForm
          mode="create"
          initial={mockInitial}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      expect(screen.queryByLabelText("顯示系統自動目錄")).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("radio", { name: "原始 HTML" }));

      expect(screen.getByLabelText("顯示系統自動目錄")).not.toBeChecked();
    });

    it("shows a description mentioning the author can provide their own TOC", async () => {
      render(
        <AdminPostForm
          mode="create"
          initial={mockInitial}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      await userEvent.click(screen.getByRole("radio", { name: "原始 HTML" }));

      expect(screen.getByText(/自行.*目錄/)).toBeInTheDocument();
    });

    it("shows the TOC control checked in edit mode when initial.showRawHtmlToc is true and submits it", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      });

      const editInitial = {
        ...mockInitial,
        title: "Old Title",
        slug: "old",
        content: "Old",
        excerpt: "Old",
        allowRawHtml: true,
        showRawHtmlToc: true,
      };

      render(
        <AdminPostForm
          mode="edit"
          postId="123"
          initial={editInitial as any}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      const tocCheckbox = screen.getByLabelText("顯示系統自動目錄");
      expect(tocCheckbox).toBeChecked();

      await userEvent.click(screen.getByRole("button", { name: "儲存" }));

      const call = fetchMock.mock.calls[0];
      const body = JSON.parse(call?.[1]?.body as string);
      expect(body.showRawHtmlToc).toBe(true);
    });

    it("toggling the TOC control in raw mode changes the submit payload", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      });

      const editInitial = {
        ...mockInitial,
        title: "Old Title",
        slug: "old",
        content: "Old",
        excerpt: "Old",
        allowRawHtml: true,
        showRawHtmlToc: false,
      };

      render(
        <AdminPostForm
          mode="edit"
          postId="123"
          initial={editInitial as any}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      const tocCheckbox = screen.getByLabelText("顯示系統自動目錄");
      expect(tocCheckbox).not.toBeChecked();

      await userEvent.click(tocCheckbox);
      expect(tocCheckbox).toBeChecked();

      await userEvent.click(screen.getByRole("button", { name: "儲存" }));

      const call = fetchMock.mock.calls[0];
      const body = JSON.parse(call?.[1]?.body as string);
      expect(body.showRawHtmlToc).toBe(true);
    });
  });

  describe("lossy mode-switch confirmation (4.2)", () => {
    it("switching visual -> raw with rich HTML content does not warn and switches immediately", async () => {
      render(
        <AdminPostForm
          mode="create"
          initial={mockInitial}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      await userEvent.type(
        screen.getByTestId("tiptap-editor"),
        '<div style="color:red">x</div>'
      );

      await userEvent.click(screen.getByRole("radio", { name: "原始 HTML" }));

      expect(screen.queryByTestId("mode-switch-warning")).not.toBeInTheDocument();
      expect(screen.getByTestId("raw-html-editor")).toHaveValue(
        '<div style="color:red">x</div>'
      );
    });

    it("switching raw -> visual with block/inline-style content shows a pre-switch warning and does not switch yet", async () => {
      const editInitial = {
        ...mockInitial,
        content: '<div style="color:red">x</div>',
        allowRawHtml: true,
      };

      render(
        <AdminPostForm
          mode="create"
          initial={editInitial as any}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      expect(screen.getByTestId("raw-html-editor")).toBeInTheDocument();

      await userEvent.click(screen.getByRole("radio", { name: "視覺編輯器" }));

      expect(screen.getByTestId("mode-switch-warning")).toBeInTheDocument();
      // 尚未切換：raw editor 仍在畫面上，內容未被 sanitize
      expect(screen.getByTestId("raw-html-editor")).toHaveValue(
        '<div style="color:red">x</div>'
      );
      expect(screen.getByRole("radio", { name: "原始 HTML" })).toBeChecked();
    });

    it("cancelling the pre-switch warning leaves mode and content unchanged", async () => {
      const editInitial = {
        ...mockInitial,
        content: '<div style="color:red">x</div>',
        allowRawHtml: true,
      };

      render(
        <AdminPostForm
          mode="create"
          initial={editInitial as any}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      await userEvent.click(screen.getByRole("radio", { name: "視覺編輯器" }));
      expect(screen.getByTestId("mode-switch-warning")).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "取消" }));

      expect(screen.queryByTestId("mode-switch-warning")).not.toBeInTheDocument();
      expect(screen.getByRole("radio", { name: "原始 HTML" })).toBeChecked();
      expect(screen.getByTestId("raw-html-editor")).toHaveValue(
        '<div style="color:red">x</div>'
      );
    });

    it("confirming the pre-switch warning switches modes without sanitizing the content itself", async () => {
      const editInitial = {
        ...mockInitial,
        content: '<div style="color:red">x</div>',
        allowRawHtml: true,
      };

      render(
        <AdminPostForm
          mode="create"
          initial={editInitial as any}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      await userEvent.click(screen.getByRole("radio", { name: "視覺編輯器" }));
      await userEvent.click(screen.getByRole("button", { name: "確認切換" }));

      expect(screen.queryByTestId("mode-switch-warning")).not.toBeInTheDocument();
      expect(screen.getByRole("radio", { name: "視覺編輯器" })).toBeChecked();
      // 切換本身不呼叫任何伺服器 sanitizer；raw 內容原樣進入視覺編輯器 state
      expect(screen.getByTestId("tiptap-editor")).toHaveValue(
        '<div style="color:red">x</div>'
      );
    });

    it("restores each mode's unsaved draft when switching back and forth within the same session", async () => {
      render(
        <AdminPostForm
          mode="create"
          initial={mockInitial}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      // 視覺模式輸入純文字內容（不觸發 lossy 警告）
      await userEvent.type(screen.getByTestId("tiptap-editor"), "<p>hello</p>");

      // 切到原始 HTML 模式（非破壞性），編輯 raw 草稿
      await userEvent.click(screen.getByRole("radio", { name: "原始 HTML" }));
      const rawEditor = screen.getByTestId("raw-html-editor");
      await userEvent.clear(rawEditor);
      await userEvent.type(rawEditor, "<p>raw draft</p>");

      // 切回視覺模式：應恢復先前的視覺草稿，而不是遺失
      await userEvent.click(screen.getByRole("radio", { name: "視覺編輯器" }));
      expect(screen.getByTestId("tiptap-editor")).toHaveValue("<p>hello</p>");

      // 再切回原始 HTML 模式：應恢復剛才編輯的 raw 草稿
      await userEvent.click(screen.getByRole("radio", { name: "原始 HTML" }));
      expect(screen.getByTestId("raw-html-editor")).toHaveValue("<p>raw draft</p>");
    });
  });
});
