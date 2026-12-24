import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { preloadEditor } from "./preload-editor";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { AdminPostForm } from "@/components/admin/post-form";
import { fetchMock, mockInitial } from "./fixtures";

vi.mock("next/navigation", async () => (await import("./mocks")).navigationMock);
vi.mock("@/components/admin/tiptap-editor", async () => (await import("./mocks")).tiptapEditorMock);
vi.mock("@/components/admin/post-form/cover-uploader", async () => (await import("./mocks")).coverUploaderMock);
vi.mock("@/components/admin/post-form/preview-modal", async () => (await import("./mocks")).previewModalMock);

const reply = (status: number, body: object) => ({ ok: status < 400, status, json: async () => body });

describe("圖片已刪除時的儲存", () => {
  beforeAll(preloadEditor);
  beforeEach(() => fetchMock.mockReset());

  it("不顯示版本衝突、保留輸入，重新選圖後恢復自動儲存", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(reply(409, { success: false, code: "MEDIA_DELETED", message: "圖片已被刪除，請重新選圖" }))
      .mockResolvedValue(reply(200, { success: true, data: { updatedAt: "2026-12-25T00:00:00.000Z" } }));
    try {
      render(<AdminPostForm mode="edit" postId="1" categories={[]} tags={[]}
        initial={{ ...mockInitial, slug: "p", title: "文章", excerpt: "摘要", content: "<p>內文</p>" }} />);
      fireEvent.change(screen.getByLabelText("標題"), { target: { value: "改過的標題" } });
      await act(() => vi.advanceTimersByTimeAsync(1100));

      expect(screen.queryByText(/偵測到版本衝突/)).not.toBeInTheDocument();
      expect(screen.getByText(/請重新選圖/)).toBeInTheDocument();
      expect(screen.getByLabelText("標題")).toHaveValue("改過的標題");

      fireEvent.click(screen.getByRole("button", { name: "Upload Cover" }));
      await act(() => vi.advanceTimersByTimeAsync(1100));

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ coverImage: "new-cover.jpg", title: "改過的標題" });
    } finally {
      vi.useRealTimers();
    }
  });
});
