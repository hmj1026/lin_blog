import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { preloadEditor } from "./preload-editor";
import { render, screen, waitFor, within } from "@testing-library/react";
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

  describe("dirty-form preview flow", () => {
    function renderEditForm() {
      const editInitial = {
        ...mockInitial,
        title: "Old Title",
        slug: "old",
        content: "Old",
        excerpt: "Old",
      };
      return render(
        <AdminPostForm
          mode="edit"
          postId="123"
          initial={editInitial}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );
    }

    it("opens the preview modal directly when the form is clean", async () => {
      renderEditForm();

      await userEvent.click(screen.getByRole("button", { name: "預覽" }));

      expect(screen.getByTestId("preview-modal")).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("shows a save-first prompt instead of the preview modal when the form is dirty", async () => {
      renderEditForm();

      const titleInput = screen.getByLabelText("標題");
      await userEvent.type(titleInput, " Edited");

      await userEvent.click(screen.getByRole("button", { name: "預覽" }));

      expect(screen.queryByTestId("preview-modal")).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "儲存並預覽" })
      ).toBeInTheDocument();
    });

    it("saves then opens the preview modal on 儲存並預覽 success", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      });

      renderEditForm();

      const titleInput = screen.getByLabelText("標題");
      await userEvent.type(titleInput, " Edited");

      await userEvent.click(screen.getByRole("button", { name: "預覽" }));
      await userEvent.click(
        screen.getByRole("button", { name: "儲存並預覽" })
      );

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/posts/123",
          expect.objectContaining({ method: "PUT" })
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId("preview-modal")).toBeInTheDocument();
      });
    });

    it("keeps form content and shows the error without opening preview on 儲存並預覽 failure", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        json: async () => ({ success: false, message: "儲存失敗了" }),
      });

      renderEditForm();

      const titleInput = screen.getByLabelText("標題");
      await userEvent.type(titleInput, " Edited");

      await userEvent.click(screen.getByRole("button", { name: "預覽" }));
      await userEvent.click(
        screen.getByRole("button", { name: "儲存並預覽" })
      );

      await waitFor(() => {
        expect(screen.getByText("儲存失敗了")).toBeInTheDocument();
      });

      expect(screen.queryByTestId("preview-modal")).not.toBeInTheDocument();
      expect(titleInput).toHaveValue("Old Title Edited");
    });
  });

  describe("sticky action bar / IA regions (4.6)", () => {
    function renderEditForm(overrides: Partial<typeof mockInitial> = {}) {
      const editInitial = {
        ...mockInitial,
        title: "Old Title",
        slug: "old",
        content: "Old",
        excerpt: "Old",
        ...overrides,
      };
      return render(
        <AdminPostForm
          mode="edit"
          postId="123"
          initial={editInitial as any}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );
    }

    it("renders a sticky action bar region containing the back link, status area, and preview/save controls", () => {
      renderEditForm();

      const actionBar = screen.getByTestId("post-form-action-bar");
      expect(actionBar).toBeInTheDocument();

      expect(
        within(actionBar).getByRole("link", { name: "返回列表" })
      ).toBeInTheDocument();
      expect(
        within(actionBar).getByTestId("post-form-status")
      ).toBeInTheDocument();
      expect(
        within(actionBar).getByRole("button", { name: "預覽" })
      ).toBeInTheDocument();
      expect(
        within(actionBar).getByRole("button", { name: "儲存" })
      ).toBeInTheDocument();
    });

    it("renders the main authoring region containing title, excerpt, mode selector, and the content editor", () => {
      renderEditForm();

      const mainRegion = screen.getByTestId("post-form-main");
      expect(mainRegion).toBeInTheDocument();

      expect(within(mainRegion).getByLabelText("標題")).toBeInTheDocument();
      expect(within(mainRegion).getByLabelText("摘要")).toBeInTheDocument();
      expect(
        within(mainRegion).getByRole("radiogroup", { name: "編輯模式" })
      ).toBeInTheDocument();
      expect(within(mainRegion).getByTestId("tiptap-editor")).toBeInTheDocument();
    });

    it("renders the settings region containing status, publish time, categories, tags, cover, featured, reading time, and SEO fields", () => {
      renderEditForm();

      const settingsRegion = screen.getByTestId("post-form-settings");
      expect(settingsRegion).toBeInTheDocument();

      expect(within(settingsRegion).getByText("狀態")).toBeInTheDocument();
      expect(
        within(settingsRegion).getByLabelText("發佈時間（可空）")
      ).toBeInTheDocument();
      expect(within(settingsRegion).getByText("分類（可多選）")).toBeInTheDocument();
      expect(within(settingsRegion).getByText("標籤（可多選）")).toBeInTheDocument();
      expect(
        within(settingsRegion).getByLabelText("閱讀時間（可空）")
      ).toBeInTheDocument();
      expect(
        within(settingsRegion).getByText("精選文章（首頁 Featured）")
      ).toBeInTheDocument();
      expect(within(settingsRegion).getByLabelText("SEO 標題")).toBeInTheDocument();
      expect(within(settingsRegion).getByLabelText("SEO 描述")).toBeInTheDocument();
      expect(within(settingsRegion).getByLabelText("OG 圖片")).toBeInTheDocument();
    });

    it("orders the regions in the DOM as action bar, then main authoring, then settings", () => {
      renderEditForm();

      const actionBar = screen.getByTestId("post-form-action-bar");
      const mainRegion = screen.getByTestId("post-form-main");
      const settingsRegion = screen.getByTestId("post-form-settings");

      expect(
        actionBar.compareDocumentPosition(mainRegion) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(
        mainRegion.compareDocumentPosition(settingsRegion) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("shows the save error message inside the action bar status area on save failure", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        json: async () => ({ success: false, message: "儲存失敗了" }),
      });

      renderEditForm();

      await userEvent.click(screen.getByRole("button", { name: "儲存" }));

      await waitFor(() => {
        expect(
          within(screen.getByTestId("post-form-action-bar")).getByTestId(
            "post-form-status"
          )
        ).toHaveTextContent("儲存失敗了");
      });
    });

    it("版面拆分後仍送出標題、摘要、分類、標籤及搜尋設定", async () => {
      fetchMock.mockImplementation(async (url: string) => Response.json({
        success: true, data: url.startsWith("/api/posts/slug-suggestion?") ? { slug: "split-title" } : {},
      }));

      render(
        <AdminPostForm
          mode="create"
          initial={mockInitial}
          categories={mockCategories as any}
          tags={mockTags as any}
        />
      );

      await userEvent.type(screen.getByLabelText("標題"), "Split Title");
      await userEvent.type(screen.getByLabelText("摘要"), "Split Excerpt");
      await userEvent.type(screen.getByTestId("tiptap-editor"), "<p>Content</p>");
      await userEvent.click(screen.getByLabelText("Tech"));
      await userEvent.click(screen.getByLabelText("React"));
      await userEvent.type(screen.getByLabelText("SEO 標題"), "Split SEO Title");
      await userEvent.type(screen.getByLabelText("SEO 描述"), "Split SEO Desc");
      await userEvent.type(screen.getByLabelText("OG 圖片"), "og.jpg");

      await userEvent.click(screen.getByRole("button", { name: "儲存" }));

      const submitted = () => fetchMock.mock.calls.find(([url, options]) => url === "/api/posts" && options.method === "POST");
      await waitFor(() => expect(submitted()).toBeDefined());
      const call = submitted();
      const body = JSON.parse(call?.[1]?.body as string);

      expect(body.title).toBe("Split Title");
      expect(body.excerpt).toBe("Split Excerpt");
      expect(body.categoryIds).toEqual(["cat1"]);
      expect(body.tagIds).toEqual(["tag1"]);
      expect(body.seoTitle).toBe("Split SEO Title");
      expect(body.seoDescription).toBe("Split SEO Desc");
      expect(body.ogImage).toBe("og.jpg");
    });
  });
});
