import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { preloadEditor } from "./preload-editor";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { AdminPostForm } from "@/components/admin/post-form";
import { fetchMock, mockCategories, mockInitial, mockTags } from "./fixtures";

vi.mock("next/navigation", async () => (await import("./mocks")).navigationMock);
vi.mock("@/components/admin/tiptap-editor", async () => (await import("./mocks")).tiptapEditorMock);
vi.mock("@/components/admin/post-form/cover-uploader", async () => (await import("./mocks")).coverUploaderMock);
vi.mock("@/components/admin/post-form/preview-modal", async () => (await import("./mocks")).previewModalMock);

const valid = { ...mockInitial, slug: "old", title: "舊標題", excerpt: "舊摘要", content: "<p>內文</p>" };

function renderForm(overrides: Record<string, unknown> = {}) {
  return render(
    <AdminPostForm
      mode="edit"
      postId="123"
      initial={{ ...valid, ...overrides }}
      categories={mockCategories}
      tags={mockTags}
    />
  );
}

const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

/** 手動儲存的另一條路徑：未儲存時按「預覽」再選「儲存並預覽」。 */
async function saveViaPreview() {
  const actionBar = within(screen.getByTestId("post-form-action-bar"));
  await act(async () => { fireEvent.click(actionBar.getByRole("button", { name: "預覽" })); });
  await click("儲存並預覽");
}

function expectError(field: HTMLElement, message: string) {
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(field).toHaveAccessibleDescription(message);
  expect(document.activeElement).toBe(field);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
}

function expectCleared(field: HTMLElement) {
  expect(field).not.toHaveAttribute("aria-invalid");
  expect(field).not.toHaveAttribute("aria-describedby");
}

describe("文章表單驗證錯誤與欄位的關聯", () => {
  beforeAll(preloadEditor);

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
  });

  it.each(["<script>文字</script>", "<style>p { color: red }</style>"])("只有 %s 時阻擋發布並聚焦內容欄", async (content) => {
    renderForm({ allowRawHtml: true, status: "PUBLISHED", content });
    await click("儲存");
    expect(screen.getByTestId("raw-html-editor")).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("伺服器回報內容無法發布時聚焦內容欄", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({
      success: false, code: "PUBLISH_CONTENT", message: "內容清理後沒有可顯示的文字或圖片",
    }, { status: 400 }));
    renderForm({ status: "PUBLISHED" });
    await click("儲存");
    expect(screen.getByTestId("tiptap-editor")).toHaveFocus();
  });

  it("原始模式輸入腳本立即提醒，換成顯示用文字或其他標籤就消失", () => {
    renderForm({ allowRawHtml: true });
    const input = screen.getByTestId("raw-html-editor");
    change(input, "<script src='demo'></script>");
    expect(screen.getByText(/內容含 <script>/)).toBeVisible();
    change(input, "&lt;script&gt;<scripture>");
    expect(screen.queryByText(/內容含 <script>/)).toBeNull();
  });

  it("帶著腳本從原始模式切換到視覺模式仍有提醒", () => {
    renderForm({ allowRawHtml: true, content: "<script>文字</script>" });
    fireEvent.click(screen.getByRole("radio", { name: "視覺編輯器" }));
    expect(screen.getByText(/內容含 <script>/)).toBeVisible();
  });

  it.each([true, false])("兩種模式均立即提醒腳本會移除（原始模式 %s）", (allowRawHtml) => {
    renderForm({ allowRawHtml, content: "<ScRiPt>文字</script>" });
    expect(screen.getByText(/內容含 <script>/)).toHaveAttribute("role", "status");
  });

  it.each([
    { label: "標題", message: "請輸入標題", next: "新標題" },
    { label: "摘要", message: "請輸入摘要", next: "新摘要" },
  ])("$label 空白時標示欄位並移動焦點，修改後清除", async ({ label, message, next }) => {
    renderForm();
    change(screen.getByLabelText(label), "");
    await saveViaPreview();

    const field = screen.getByLabelText(label);
    expectError(field, message);

    change(field, next);
    expectCleared(field);
  });

  it("slug 格式錯誤只顯示一次訊息", async () => {
    renderForm();
    const field = screen.getByLabelText("Slug（網址）");
    change(field, "有/斜線");
    await click("儲存");

    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(document.activeElement).toBe(field);
    const describedBy = field.getAttribute("aria-describedby")!;
    const message = document.getElementById(describedBy)!.textContent!;
    expect(message).not.toBe("");
    // 欄位下方與操作列狀態各一次
    expect(screen.getAllByText(message)).toHaveLength(2);

    change(field, "new-slug");
    expectCleared(field);
  });

  it("視覺編輯器內容空白時標示編輯區，修改後清除", async () => {
    renderForm({ content: "<p></p>" });
    await click("儲存");

    const field = screen.getByTestId("tiptap-editor");
    expectError(field, "請輸入內容");

    change(field, "<p>新內容</p>");
    expectCleared(field);
  });

  it("原始 HTML 模式內容空白時標示文字框，修改後清除", async () => {
    renderForm({ allowRawHtml: true });
    change(screen.getByTestId("raw-html-editor"), "");
    await saveViaPreview();

    const field = screen.getByTestId("raw-html-editor");
    expectError(field, "請輸入內容");

    change(field, "<p>新內容</p>");
    expectCleared(field);
  });

  it("發佈時間格式錯誤時標示欄位，修改後清除", async () => {
    renderForm({ publishedAt: "不是時間" });
    await click("儲存");

    const field = screen.getByLabelText("發佈時間（可空）");
    expectError(field, "發佈時間格式不正確");

    change(field, "2026-01-02T03:04");
    expectCleared(field);
  });

  it("自動儲存驗證失敗時不搶焦點也不標示欄位", async () => {
    vi.useFakeTimers();
    try {
      renderForm();
      const slug = screen.getByLabelText("Slug（網址）");
      const title = screen.getByLabelText("標題");
      title.focus();
      change(title, "");
      await act(() => vi.advanceTimersByTimeAsync(1500));

      expect(document.activeElement).toBe(title);
      expect(title).not.toHaveAttribute("aria-invalid");
      expect(slug).not.toHaveAttribute("aria-invalid");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
