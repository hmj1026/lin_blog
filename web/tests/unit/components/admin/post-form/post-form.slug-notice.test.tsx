import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminPostForm } from "@/components/admin/post-form";
import { preloadEditor } from "./preload-editor";
import { fetchMock, mockInitial } from "./fixtures";

vi.mock("next/navigation", async () => (await import("./mocks")).navigationMock);
vi.mock("@/components/admin/tiptap-editor", async () => (await import("./mocks")).tiptapEditorMock);
vi.mock("@/components/admin/post-form/cover-uploader", async () => (await import("./mocks")).coverUploaderMock);
vi.mock("@/components/admin/post-form/preview-modal", async () => (await import("./mocks")).previewModalMock);

const published = { ...mockInitial, slug: "old", title: "標題", excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED" as const };
const show = (initial: object) => render(<AdminPostForm mode="edit" postId="p1" initial={{ ...published, ...initial }} categories={[]} tags={[]} />);

async function rename(value: string) {
  const input = screen.getByLabelText("Slug（網址）");
  await userEvent.clear(input);
  await userEvent.type(input, value);
}
const notice = () => screen.queryByTestId("slug-change-notice");

describe("文章代稱變更說明", () => {
  beforeAll(preloadEditor);
  beforeEach(() => fetchMock.mockReset());

  it("已發布的文章改代稱時，欄位旁顯示新舊網址與轉址", async () => {
    show({});
    expect(notice()).not.toBeInTheDocument();
    await rename("新網址");
    expect(notice()).toHaveTextContent("/blog/old");
    expect(notice()).toHaveTextContent("/blog/新網址");
    expect(notice()).toHaveTextContent("舊網址會自動轉址");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await rename("old");
    expect(notice()).not.toBeInTheDocument();
  });

  it("實戰案例使用案例網址", async () => {
    show({ type: "CASE" });
    await rename("new");
    expect(notice()).toHaveTextContent("/cases/old");
    expect(notice()).toHaveTextContent("/cases/new");
  });

  it("草稿不顯示", async () => {
    show({ status: "DRAFT" });
    await rename("new");
    expect(notice()).not.toBeInTheDocument();
  });

  it("儲存不需確認，送出新代稱後仍保留說明", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: {} }) });
    show({});
    await rename("new");
    await userEvent.click(screen.getByRole("button", { name: "儲存" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/posts/p1", expect.objectContaining({ body: expect.stringContaining('"slug":"new"') }));
    expect(notice()).toHaveTextContent("/blog/old");
  });
});
