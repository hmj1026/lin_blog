import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminPostForm } from "@/components/admin/post-form";
import { fetchMock, mockCategories, mockInitial, mockTags } from "./fixtures";
import { preloadEditor } from "./preload-editor";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/components/admin/tiptap-editor", async () => (await import("./mocks")).tiptapEditorMock);
vi.mock("@/components/admin/post-form/cover-uploader", async () => (await import("./mocks")).coverUploaderMock);
vi.mock("@/components/admin/post-form/preview-modal", () => ({ PreviewModal: ({ slug }: { slug: string }) => <div data-testid="preview">{slug}</div> }));

const AUTOSAVE = { timeout: 3000 };
const URL = "/api/posts/p1/draft";
const base = { ...mockInitial, title: "標題", slug: "draft-slug", excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED" as const };
const meta = { revision: 4, editorName: "阿明", updatedAt: "2026-12-31T00:00:00.000Z" };
const reply = (data: unknown = { revision: 5, editorName: "小編", updatedAt: "2026-12-31T01:00:00.000Z" }) => Response.json({ success: true, data });
const reject = (status: number, message: string, headers = {}) => Response.json({ success: false, message }, { status, headers });

function setup({ initial = {}, draft = null as typeof meta | null, type = "ARTICLE" as "ARTICLE" | "CASE" } = {}) {
  const values = { ...base, type, ...initial };
  render(<AdminPostForm mode="edit" postId="p1" initial={values} categories={mockCategories} tags={mockTags}
    live={{ slug: "public-slug", type, publicRevision: 100, draft, disclosure: { metrics: [], brandName: null, brandPublic: false } }} />);
  return userEvent.setup();
}
const calls = (method: string) => fetchMock.mock.calls.filter(([, options]) => options.method === method);
const bodyOf = (call: (typeof fetchMock.mock.calls)[number]) => JSON.parse(call[1].body);
const edit = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("公開中文章的編輯頁", () => {
  beforeAll(preloadEditor);
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset().mockImplementation(async () => reply());
  });
  afterEach(() => vi.useRealTimers());

  it("停止輸入後自動存成未發布的變更，不碰公開內容的端點，也不離開頁面", async () => {
    setup();
    expect(screen.getByText("沒有未發布的變更")).toBeVisible();
    edit("標題", "新標題");

    expect(await screen.findByText("變更已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(fetchMock.mock.calls.map(([url, { method }]) => [url, method])).toEqual([[URL, "PUT"]]);
    const body = bodyOf(fetchMock.mock.calls[0]!);
    expect(body).toMatchObject({ revision: 0, publicRevision: 100, content: { title: "新標題", slug: "draft-slug", content: "<p>內文</p>" } });
    for (const field of ["status", "featured", "updatedAt"]) expect(body.content).not.toHaveProperty(field);
    expect(screen.getByText(/最後編輯者：小編（.+）/)).toBeVisible();
    expect(push).not.toHaveBeenCalled();
  });

  it("尚未填完也會儲存，按發布時指出欄位且不送出", async () => {
    const user = setup();
    edit("標題", "");
    expect(await screen.findByText("變更已儲存", {}, AUTOSAVE)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(screen.getByLabelText("標題")).toHaveFocus();
    expect(screen.getByLabelText("標題")).toHaveAttribute("aria-invalid", "true");
    expect(calls("POST")).toHaveLength(0);
  });

  it("按儲存立即送出；沒有修改時不建立變更", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    expect(fetchMock).not.toHaveBeenCalled();
    edit("摘要", "新摘要");
    await user.click(screen.getByRole("button", { name: "儲存" }));
    expect(calls("PUT")).toHaveLength(1);
    expect(push).not.toHaveBeenCalled();
  });

  it("會被剝除的格式暫停自動儲存，確認後才以手動儲存送出", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = setup();
    fireEvent.change(screen.getByTestId("tiptap-editor"), { target: { value: '<section style="color:red"><p>樣式</p></section>' } });
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText(/已暫停自動儲存/)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "儲存" }));
    const dialog = await screen.findByRole("dialog");
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(within(dialog).getAllByRole("button").at(-1)!);
    await waitFor(() => expect(calls("PUT")).toHaveLength(1));
  });

  it("發布送出修訂號，回報略過的分類與標籤，之後的變更以新的公開版本為基準", async () => {
    const user = setup({ draft: meta });
    fetchMock.mockImplementation(async (_url, { method }) => (method === "POST"
      ? reply({ publicRevision: 200, skippedCategories: ["舊分類"], skippedTags: ["舊標籤"] }) : reply()));
    await user.click(screen.getByRole("button", { name: "發布" }));

    expect(await screen.findByText("已發布")).toBeVisible();
    expect(calls("POST")[0]![0]).toBe(`${URL}/publish`);
    expect(bodyOf(calls("POST")[0]!)).toEqual({ revision: 4 });
    expect(screen.getByText(/已刪除.*舊分類、舊標籤/)).toBeVisible();

    edit("標題", "再改");
    await waitFor(() => expect(calls("PUT")).toHaveLength(1), AUTOSAVE);
    expect(bodyOf(calls("PUT")[0]!)).toMatchObject({ revision: 0, publicRevision: 200 });
  });

  it("公開內容已改變時說明並要求確認，確認才帶上看到的版本", async () => {
    const user = setup({ draft: meta });
    fetchMock.mockImplementationOnce(async () => reject(428, "公開內容已經更新", { "x-public-revision": "150" }));
    await user.click(screen.getByRole("button", { name: "發布" }));
    const dialog = await screen.findByRole("dialog", { name: "公開內容已更新" });
    expect(calls("POST")).toHaveLength(1);

    fetchMock.mockImplementation(async () => reply({ publicRevision: 200, skippedCategories: [], skippedTags: [] }));
    await user.click(within(dialog).getByRole("button", { name: "仍要發布" }));
    expect(await screen.findByText("已發布")).toBeVisible();
    expect(bodyOf(calls("POST")[1]!)).toEqual({ revision: 4, confirm: 150 });
  });

  it("他人已儲存時保留輸入，可以我的內容取代對方版本", async () => {
    const user = setup({ draft: meta });
    fetchMock.mockImplementationOnce(async () => reject(412, "未發布的變更已被其他人修改"));
    edit("標題", "我的標題");
    expect(await screen.findByText(/已被其他人修改.*輸入還在畫面上/, {}, AUTOSAVE)).toBeVisible();
    expect(screen.getByLabelText("標題")).toHaveValue("我的標題");
    expect(screen.getByRole("button", { name: "載入最新變更" })).toBeEnabled();

    fetchMock.mockImplementation(async (_url, { method }) => reply(method === "GET" ? { ...meta, revision: 9 } : undefined));
    await user.click(screen.getByRole("button", { name: "以我的內容取代" }));
    await waitFor(() => expect(calls("PUT")).toHaveLength(2));
    expect(calls("GET")[0]![0]).toBe(URL);
    expect(bodyOf(calls("PUT")[1]!)).toMatchObject({ revision: 9, content: { title: "我的標題" } });
  });

  it("連線失敗時的訊息也稱為變更，不與草稿狀態混淆", async () => {
    setup();
    fetchMock.mockImplementation(async () => new Response("", { status: 502 }));
    edit("標題", "新標題");
    expect(await screen.findByText(/變更儲存失敗/, {}, AUTOSAVE)).toBeVisible();
  });

  it("捨棄須先確認，並說明無法復原", async () => {
    const user = setup({ draft: meta });
    await user.click(screen.getByRole("button", { name: "捨棄變更" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("捨棄後編輯畫面回到目前公開的內容，變更無法復原。");
    expect(screen.getByRole("dialog", { name: "捨棄變更" })).toBeVisible();
    expect(calls("DELETE")).toHaveLength(0);
    fetchMock.mockImplementation(async () => reject(412, "已被其他人修改"));
    await user.click(screen.getByRole("button", { name: "確認捨棄" }));
    expect(bodyOf(calls("DELETE")[0]!)).toEqual({ revision: 4 });
  });

  it("案例內容含未公開的品牌名稱時，發布前指出位置", async () => {
    const user = setup({ type: "CASE", draft: meta, initial: {
      excerpt: "與秘密品牌合作", brandName: "秘密品牌", brandPublic: false, industryId: "i1",
    } });
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(await screen.findByRole("dialog", { name: "內容含有未公開的品牌名稱" })).toHaveTextContent("摘要");
    expect(calls("POST")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "確認發布" }));
    await waitFor(() => expect(calls("POST")).toHaveLength(1));
  });

  it("不提供精選與狀態選項，說明到列表操作；排程只用於首次發布", () => {
    setup();
    expect(screen.queryByRole("checkbox", { name: /精選文章/ })).toBeNull();
    expect(screen.getByText(/精選.*列表.*立即生效/)).toBeVisible();
    expect(screen.queryByRole("radio", { name: "草稿" })).toBeNull();
    edit("發佈時間（可空）", "2099-01-01T00:00");
    expect(screen.getByText(/排程只用於首次發布/)).toBeVisible();
  });

  it("年份輸入超過四位數時頁面不中斷，照原樣送出由伺服器回報", async () => {
    setup();
    fetchMock.mockImplementation(async () => reject(400, "發佈時間格式不正確"));
    edit("發佈時間（可空）", "20260-01-01T00:00");
    expect(await screen.findByText(/發佈時間格式不正確/, {}, AUTOSAVE)).toBeVisible();
    expect(bodyOf(calls("PUT")[0]!).content.publishedAt).toBe("20260-01-01T00:00");
  });

  it("預覽使用公開代稱，網址提示比對公開網址", async () => {
    const user = setup({ draft: meta });
    expect(screen.getByTestId("slug-change-notice")).toHaveTextContent("/blog/public-slug");
    await user.click(screen.getByRole("button", { name: "預覽" }));
    expect(screen.getByTestId("preview")).toHaveTextContent("public-slug");
  });
});

describe("尚未公開的文章", () => {
  beforeAll(preloadEditor);
  beforeEach(() => { vi.clearAllMocks(); fetchMock.mockReset(); });

  it("維持直接儲存；儲存時剛好已公開，輸入保留並提示重新載入", async () => {
    fetchMock.mockImplementation(async () => Response.json(
      { success: false, message: "這篇內容目前公開中，請重新載入", code: "VERSION_CONFLICT" }, { status: 409 }));
    const user = userEvent.setup();
    render(<AdminPostForm mode="edit" postId="p1" initial={{ ...base, publishedAt: "2099-01-01T00:00" }} categories={mockCategories} tags={mockTags} />);
    expect(screen.getByRole("checkbox", { name: /精選文章/ })).toBeVisible();
    edit("標題", "排程中的修改");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByText(/目前公開中/)).toBeVisible();
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/posts/p1");
    expect(screen.getByRole("button", { name: "重新載入最新版本" })).toBeVisible();
    expect(screen.getByLabelText("標題")).toHaveValue("排程中的修改");
    expect(push).not.toHaveBeenCalled();
  });
});
