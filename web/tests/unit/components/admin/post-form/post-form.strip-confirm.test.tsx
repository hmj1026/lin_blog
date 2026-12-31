import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { preloadEditor } from "./preload-editor";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { AdminPostForm } from "@/components/admin/post-form";
import { fetchMock, mockCategories, mockInitial, mockTags } from "./fixtures";

const push = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/components/admin/tiptap-editor", async () => (await import("./mocks")).tiptapEditorMock);
vi.mock("@/components/admin/post-form/cover-uploader", async () => (await import("./mocks")).coverUploaderMock);
vi.mock("@/components/admin/post-form/preview-modal", async () => (await import("./mocks")).previewModalMock);

const RICH = '<div style="color:red">rich</div>';
const DIALOG = { name: "移除格式並儲存？" };

function renderRichDraft() {
  return render(
    <AdminPostForm
      mode="edit"
      postId="123"
      initial={{ ...mockInitial, title: "舊標題", slug: "old", excerpt: "摘要", content: RICH }}
      categories={mockCategories}
      tags={mockTags}
    />
  );
}

const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

describe("以一般模式儲存前的確認", () => {
  beforeAll(preloadEditor);

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
  });

  it("等待回答時不顯示儲存中，確認後只送出一次並導頁", async () => {
    renderRichDraft();
    await click("儲存");

    expect(screen.getByRole("dialog", DIALOG)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "儲存中..." })).not.toBeInTheDocument();
    await click("儲存");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();

    const confirm = within(screen.getByRole("dialog", DIALOG)).getByRole("button", { name: "移除格式並儲存" });
    await act(async () => { fireEvent.click(confirm); });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).content).toBe(RICH);
    expect(push).toHaveBeenCalledWith("/admin/posts");
  });

  it("按 Esc 視為取消，不送出也不導頁，之後可再次詢問", async () => {
    renderRichDraft();
    await click("儲存");
    await act(async () => {
      fireEvent(screen.getByRole("dialog", DIALOG), new Event("cancel", { cancelable: true }));
    });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();

    await click("儲存");
    expect(screen.getByRole("dialog", DIALOG)).toBeInTheDocument();
  });

  it("儲存並預覽在取消後不開啟預覽", async () => {
    renderRichDraft();
    fireEvent.change(screen.getByLabelText("標題"), { target: { value: "新標題" } });
    await click("預覽");
    await click("儲存並預覽");
    const dialog = within(screen.getByRole("dialog", DIALOG));
    await act(async () => { fireEvent.click(dialog.getByRole("button", { name: "取消" })); });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("preview-modal")).not.toBeInTheDocument();
    expect(screen.getByTestId("save-first-prompt")).toBeInTheDocument();
  });

  it("欄位驗證未通過時不詢問", async () => {
    renderRichDraft();
    fireEvent.change(screen.getByLabelText("Slug（網址）"), { target: { value: "有/斜線" } });
    await click("儲存");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("對話框開啟期間自動儲存不送出內容", async () => {
    vi.useFakeTimers();
    try {
      renderRichDraft();
      fireEvent.change(screen.getByLabelText("標題"), { target: { value: "新標題" } });
      await click("儲存");
      await act(() => vi.advanceTimersByTimeAsync(1500));

      expect(screen.getByRole("dialog", DIALOG)).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("元件卸載時結束未回答的等待，不送出請求", async () => {
    const { unmount } = renderRichDraft();
    await click("儲存");
    await act(async () => unmount());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});
