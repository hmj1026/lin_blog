import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { preloadEditor } from "./preload-editor";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminPostForm } from "@/components/admin/post-form";
import { fetchMock, mockCategories, mockInitial, mockTags } from "./fixtures";

const push = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/components/admin/tiptap-editor", async () => (await import("./mocks")).tiptapEditorMock);
vi.mock("@/components/admin/post-form/cover-uploader", async () => (await import("./mocks")).coverUploaderMock);
vi.mock("@/components/admin/post-form/preview-modal", async () => (await import("./mocks")).previewModalMock);

describe("AdminPostForm", () => {
  beforeAll(preloadEditor);

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
  });

  it("renders create form", () => {
    render(
      <AdminPostForm
        mode="create"
        initial={mockInitial}
        categories={mockCategories as any}
        tags={mockTags as any}
      />
    );
    expect(screen.getByText("新增文章")).toBeInTheDocument();
  });

  it("validates required fields", async () => {
    render(
      <AdminPostForm
        mode="create"
        initial={mockInitial}
        categories={mockCategories as any}
        tags={mockTags as any}
      />
    );

    // 空白時仍可按下，改為指出第一個缺漏的欄位且不送出請求
    await userEvent.click(screen.getByRole("button", { name: "儲存" }));
    expect(screen.getByLabelText("標題")).toHaveFocus();
    expect(screen.getByLabelText("標題")).toHaveAttribute("aria-invalid", "true");
    expect(fetchMock).not.toHaveBeenCalled();

    // Fill Title
    await userEvent.type(screen.getByLabelText("標題"), "My Title");
    // Verify slug auto-generation
    expect(screen.getByLabelText("Slug（網址）")).toHaveValue("my-title");

    // Fill Excerpt
    await userEvent.type(screen.getByLabelText("摘要"), "My Excerpt");

    // Fill Content
    await userEvent.type(screen.getByTestId("tiptap-editor"), "<p>Content</p>");

    // Check if button enabled
    await waitFor(() => {
        expect(screen.getByRole("button", { name: "儲存" })).toBeEnabled();
    });
  });

  function createPayload() {
    const request = fetchMock.mock.calls.find(([url, options]) => url === "/api/posts" && options.method === "POST");
    return JSON.parse(request?.[1].body);
  }

  it("送出新增文章表單", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });

    render(
      <AdminPostForm
        mode="create"
        initial={mockInitial}
        categories={mockCategories as any}
        tags={mockTags as any}
      />
    );

    expect(screen.getByLabelText("類型")).toHaveValue("ARTICLE");
    await userEvent.selectOptions(screen.getByLabelText("類型"), "CASE");
    // Fill all required
    await userEvent.type(screen.getByLabelText("標題"), "My Title");
    await userEvent.type(screen.getByLabelText("摘要"), "My Excerpt");
    await userEvent.type(screen.getByTestId("tiptap-editor"), "<p>Content</p>");

    const saveButton = screen.getByRole("button", { name: "儲存" });
    await userEvent.click(saveButton);

    expect(createPayload().type).toBe("CASE");
    expect(fetchMock).toHaveBeenCalledWith("/api/posts", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining("My Title"),
    }));
  });

  it("新增文章時預設不顯示原始 HTML 目錄", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });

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
    await userEvent.type(screen.getByTestId("tiptap-editor"), "<p>Content</p>");

    const saveButton = screen.getByRole("button", { name: "儲存" });
    await userEvent.click(saveButton);

    const body = createPayload();
    expect(body.showRawHtmlToc).toBe(false);
  });

  it("submits edit form", async () => {
     fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });

    const editInitial = { ...mockInitial, title: "Old Title", slug: "old", content: "Old", excerpt: "Old" };

    render(
      <AdminPostForm
        mode="edit"
        postId="123"
        initial={editInitial}
        categories={mockCategories as any}
        tags={mockTags as any}
      />
    );

    expect(screen.getByDisplayValue("Old Title")).toBeInTheDocument();

    // Update title
    const titleInput = screen.getByLabelText("標題");
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, "New Title");

    // Click save
    await userEvent.click(screen.getByRole("button", { name: "儲存" }));

    expect(fetchMock).toHaveBeenCalledWith("/api/posts/123", expect.objectContaining({
      method: "PUT",
      body: expect.stringContaining("New Title"),
    }));
  });

  // 公開中的文章改存成未發布的變更，見 post-form.live-draft.test.tsx
  it("時間未到的已發布文章儲存以 PUT 送出載入時的版本時間，成功後回列表", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
    const updatedAt = "2026-01-01T00:00:00.000Z";

    render(
      <AdminPostForm
        mode="edit"
        postId="123"
        initial={{ ...mockInitial, title: "標題", slug: "old", content: "<p>內文</p>", excerpt: "摘要", status: "PUBLISHED", publishedAt: "2099-01-01T00:00", updatedAt }}
        categories={mockCategories}
        tags={mockTags}
      />
    );

    await userEvent.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/posts"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/posts/123");
    expect(options.method).toBe("PUT");
    expect(JSON.parse(options.body)).toMatchObject({ status: "PUBLISHED", updatedAt });
  });

  it("reflects a loaded showRawHtmlToc=true value in the edit submit payload", async () => {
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

    await userEvent.click(screen.getByRole("button", { name: "儲存" }));

    const call = fetchMock.mock.calls[0];
    const body = JSON.parse(call?.[1]?.body as string);
    expect(body.showRawHtmlToc).toBe(true);
  });
});
