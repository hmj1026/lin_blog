import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminPostForm } from "@/components/admin/post-form";
import { leaveReloadNotice, takeReloadNotice } from "@/components/admin/reload-notice";
import { fetchMock, mockCategories, mockInitial, mockTags } from "./fixtures";
import { preloadEditor } from "./preload-editor";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/components/admin/tiptap-editor", async () => (await import("./mocks")).tiptapEditorMock);
vi.mock("@/components/admin/post-form/cover-uploader", async () => (await import("./mocks")).coverUploaderMock);
vi.mock("@/components/admin/post-form/preview-modal", () => ({ PreviewModal: ({ slug }: { slug: string }) => <div data-testid="preview">{slug}</div> }));

const AUTOSAVE = { timeout: 3000 };
const URL = "/api/posts/p1/draft";
const WITHDRAW = "/api/posts/p1/withdraw";
const base = { ...mockInitial, title: "標題", slug: "draft-slug", excerpt: "摘要", content: "<p>內文</p>", status: "PUBLISHED" as const };
const meta = { revision: 4, editorName: "阿明", updatedAt: "2026-12-31T00:00:00.000Z" };
const reply = (data: unknown = { revision: 5, editorName: "小編", updatedAt: "2026-12-31T01:00:00.000Z" }) => Response.json({ success: true, data });
const reject = (status: number, message: string, headers = {}, code?: string) => Response.json({ success: false, message, code }, { status, headers });

function setup({ initial = {}, draft = null as typeof meta | null, type = "ARTICLE" as "ARTICLE" | "CASE" } = {}) {
  const values = { ...base, type, ...initial };
  render(<AdminPostForm mode="edit" postId="p1" initial={values} categories={mockCategories} tags={mockTags}
    live={{ slug: "public-slug", type, publicRevision: 100, draft, disclosure: { metrics: [], casePeriod: null, brandName: null, brandPublic: false } }} />);
  return userEvent.setup();
}
const calls = (method: string) => fetchMock.mock.calls.filter(([, options]) => options.method === method);
const bodyOf = (call: (typeof fetchMock.mock.calls)[number]) => JSON.parse(call[1].body);
const edit = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const TIME = "發佈時間（可空）";
/** 系統填入的時間，以及欄位顯示的台北時間。 */
const FILLED = "2026-12-31T02:03:04.000Z";
const FILLED_INPUT = "2026-12-31T10:03:04";
/** 超過自動儲存的等待時間仍沒有送出新的請求。 */
async function expectNoAutosave() {
  const sent = fetchMock.mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 1300));
  expect(fetchMock).toHaveBeenCalledTimes(sent);
}

describe("公開中文章的編輯頁", () => {
  beforeAll(preloadEditor);
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset().mockImplementation(async () => reply());
    sessionStorage.clear();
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

  it("以純文字貼入的標籤不會被移除，照常自動儲存", async () => {
    setup();
    const content = '<p>&lt;div style="color:red"&gt;測試&lt;/div&gt;</p>';
    fireEvent.change(screen.getByTestId("tiptap-editor"), { target: { value: content } });
    await waitFor(() => expect(calls("PUT")).toHaveLength(1), AUTOSAVE);
    expect(bodyOf(calls("PUT")[0]!)).toMatchObject({ content: { content } });
    expect(screen.queryByText(/已暫停自動儲存/)).toBeNull();
  });

  it("會移除格式的內容暫停自動儲存，確認後才以手動儲存送出", async () => {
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
    expect(bodyOf(calls("POST")[0]!)).toEqual({ revision: 4, publicRevision: 100 });
    expect(screen.getByText(/已刪除.*舊分類、舊標籤/)).toBeVisible();

    edit("標題", "再改");
    await waitFor(() => expect(calls("PUT")).toHaveLength(1), AUTOSAVE);
    expect(bodyOf(calls("PUT")[0]!)).toMatchObject({ revision: 0, publicRevision: 200 });
  });

  it("沒有發佈時間時說明會自動填入；發布後顯示實際時間，不算未儲存，之後的變更帶著同一個時間", async () => {
    const user = setup({ draft: meta });
    expect(screen.getByLabelText(TIME)).toHaveAccessibleDescription("留空時，發布當下自動填入");
    fetchMock.mockImplementation(async (_url, { method }) => (method === "POST" ? reply({ publicRevision: 200, publishedAt: FILLED }) : reply()));
    await user.click(screen.getByRole("button", { name: "發布" }));

    expect(await screen.findByText("已發布")).toBeVisible();
    expect(screen.getByLabelText(TIME)).toHaveValue(FILLED_INPUT);
    await expectNoAutosave();

    edit("標題", "再改");
    await waitFor(() => expect(calls("PUT")).toHaveLength(1), AUTOSAVE);
    expect(bodyOf(calls("PUT")[0]!).content).toMatchObject({ title: "再改", publishedAt: FILLED });
  });

  it("發布期間自己填了時間，保留輸入並存成新的變更", async () => {
    const user = setup({ draft: meta });
    let finish!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockImplementation(async () => reply());
    await user.click(screen.getByRole("button", { name: "發布" }));
    edit(TIME, "2026-01-01T08:00:00");
    finish(reply({ publicRevision: 200, publishedAt: FILLED }));

    await waitFor(() => expect(calls("PUT")).toHaveLength(1), AUTOSAVE);
    expect(bodyOf(calls("PUT")[0]!).content.publishedAt).toBe("2026-01-01T00:00:00.000Z");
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
    expect(bodyOf(calls("POST")[1]!)).toEqual({ revision: 4, publicRevision: 100, confirm: 150 });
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
    await user.click(screen.getByRole("button", { name: "確認取代" }));
    await waitFor(() => expect(calls("PUT")).toHaveLength(2));
    expect(calls("GET")[0]![0]).toBe(URL);
    expect(bodyOf(calls("PUT")[1]!)).toMatchObject({ revision: 9, content: { title: "我的標題" } });
  });

  it("載入最新變更前先確認並提醒複製輸入，取消後輸入仍在", async () => {
    const user = setup({ draft: meta });
    fetchMock.mockImplementation(async () => reject(412, "未發布的變更已被其他人修改"));
    edit("標題", "我的標題");
    await user.click(await screen.findByRole("button", { name: "載入最新變更" }, AUTOSAVE));
    expect(screen.getByRole("dialog", { name: "載入最新變更" })).toHaveTextContent(/載入對方.*版本.*輸入會遺失.*先複製/);
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.getByLabelText("標題")).toHaveValue("我的標題");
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

  it("編輯期間被下架時停止自動儲存，重新載入前先確認並提醒複製輸入", async () => {
    const user = setup();
    fetchMock.mockImplementation(async () => reject(409, "這篇內容目前未公開", {}, "POST_NOT_PUBLIC"));
    edit("標題", "我的修改");
    expect(await screen.findByText(/目前未公開/, {}, AUTOSAVE)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "重新載入" }));
    expect(screen.getByRole("dialog", { name: "尚有未儲存變更" })).toHaveTextContent(/遺失.*先複製/);
    expect(screen.getByLabelText("標題")).toHaveValue("我的修改");
  });

  it.each([
    ["直接發布", { brandName: "公開品牌", brandPublic: true }, null],
    ["經確認視窗發布", { excerpt: "與秘密品牌合作", brandName: "秘密品牌", brandPublic: false, industryId: "i1" }, "確認發布"],
  ])("%s成功後，焦點移到狀態文字", async (_name, initial, confirm) => {
    const user = setup({ type: "CASE", draft: meta, initial: { industryId: "i1", ...initial } });
    fetchMock.mockImplementation(async () => reply({ publicRevision: 200 }));
    await user.click(screen.getByRole("button", { name: "發布" }));
    if (confirm) await user.click(await screen.findByRole("button", { name: confirm }));
    await waitFor(() => expect(screen.getByText("已發布")).toHaveFocus());
  });

  it("還原版本時說明公開內容不變、會取代既有變更，並帶上看到的修訂號", async () => {
    const user = setup({ draft: meta });
    fetchMock.mockImplementation(async (_url, options) => (options?.method === "POST"
      ? reply({ skippedCategories: ["舊分類"], skippedTags: [], warnings: [] })
      : reply([{ id: "v1", title: "舊標題", editorName: "阿明", createdAt: meta.updatedAt }])));
    await user.click(screen.getByRole("button", { name: "變更紀錄" }));
    await user.click(await screen.findByRole("button", { name: "還原" }));
    expect(screen.getByRole("dialog", { name: "確認還原版本" })).toHaveTextContent(/公開內容不變.*取代目前未發布的變更/);
    await user.click(screen.getByRole("button", { name: "確認還原" }));
    expect(await screen.findByRole("dialog", { name: "已還原版本" })).toHaveTextContent("舊分類");
    const [call] = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST");
    expect(call![0]).toBe("/api/posts/p1/versions/v1");
    expect(bodyOf(call!)).toEqual({ draftRevision: 4 });
  });

  it("改回草稿先儲存輸入並確認，無法併入時顯示原因、留在原頁", async () => {
    const user = setup();
    fetchMock.mockImplementation(async (url) => (url === WITHDRAW ? reject(409, "代稱已被使用") : reply()));
    edit("標題", "最後的修改");
    await user.click(screen.getByRole("button", { name: "改回草稿" }));
    expect(screen.getByRole("dialog", { name: "改回草稿" })).toHaveTextContent(/訪客.*看不到.*變更.*草稿內容.*變更紀錄/);
    expect(fetchMock.mock.calls.filter(([url]) => url === WITHDRAW)).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "確認改回草稿" }));

    expect(await screen.findByText("代稱已被使用")).toBeVisible();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([URL, WITHDRAW]);
    expect(screen.getByLabelText("標題")).toHaveValue("最後的修改");
  });

  it("改回草稿期間又有輸入時不重新載入，提醒先複製", async () => {
    const user = setup();
    let finish!: (response: Response) => void;
    fetchMock.mockImplementation((url) => (url === WITHDRAW
      ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve(reject(409, "這篇內容目前未公開", {}, "POST_NOT_PUBLIC"))));
    await user.click(screen.getByRole("button", { name: "改回草稿" }));
    await user.click(screen.getByRole("button", { name: "確認改回草稿" }));
    await waitFor(() => expect(finish).toBeDefined());
    edit("標題", "最後輸入");
    finish(reply(null));
    expect(await screen.findByText(/已改回草稿.*先複製/)).toBeVisible();
    expect(takeReloadNotice()).toBeNull();
    expect(screen.getByLabelText("標題")).toHaveValue("最後輸入");
    expect(await screen.findByRole("button", { name: "重新載入" }, AUTOSAVE)).toBeEnabled();
  });

  it("改回草稿成功後留下訊息，由重新載入後的頁面告知", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "改回草稿" }));
    await user.click(screen.getByRole("button", { name: "確認改回草稿" }));
    await waitFor(() => expect(takeReloadNotice()).toMatch(/已改回草稿.*訪客看不到/));
  });

  it("捨棄變更並重新載入後，焦點在狀態文字而不是頁面開頭；只發生一次", async () => {
    const user = setup({ draft: meta });
    fetchMock.mockImplementation(async () => reply(null));
    await user.click(screen.getByRole("button", { name: "捨棄變更" }));
    await user.click(screen.getByRole("button", { name: "確認捨棄" }));
    await waitFor(() => expect(sessionStorage).toHaveLength(1));

    cleanup();
    setup();
    await waitFor(() => expect(screen.getByText("沒有未發布的變更")).toHaveFocus());
    cleanup();
    setup();
    expect(screen.getByText("沒有未發布的變更")).not.toHaveFocus();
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

  const updatedAt = "2026-12-31T00:00:00.000Z";
  function setupDirect(initial = {}, props = {}) {
    render(<AdminPostForm mode="edit" postId="p1" initial={{ ...base, updatedAt, ...initial }} categories={mockCategories} tags={mockTags} {...props} />);
    return userEvent.setup();
  }

  it("儲存並預覽後已公開，改為編輯未發布的變更，儲存期間輸入的內容保留並自動存成變更", async () => {
    const user = setupDirect({ status: "DRAFT" });
    const publicAt = "2026-12-31T02:00:00.000Z";
    let finish!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; })).mockImplementation(async () => reply());
    await user.click(screen.getByRole("radio", { name: "已發佈" }));
    await user.click(screen.getByRole("button", { name: "預覽" }));
    await user.click(screen.getByRole("button", { name: "儲存並預覽" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    edit("標題", "儲存期間又改");
    finish(Response.json({ success: true, data: { id: "p1", updatedAt: publicAt, isPublic: true } }));

    expect(await screen.findByText(/目前公開中。編輯會自動存成未發布的變更/)).toBeVisible();
    expect(screen.getByTestId("preview")).toHaveTextContent("draft-slug");
    expect(screen.getByLabelText("標題")).toHaveValue("儲存期間又改");
    edit("摘要", "切換後再改");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), AUTOSAVE);
    expect(fetchMock.mock.calls[1]![0]).toBe(URL);
    expect(bodyOf(fetchMock.mock.calls[1]!)).toMatchObject({
      revision: 0, publicRevision: Date.parse(publicAt), content: { title: "儲存期間又改", excerpt: "切換後再改" },
    });
    expect(await screen.findByText("變更已儲存")).toBeVisible();
  });

  it("留空直接公開後顯示系統填入的時間，不算未儲存，之後的變更帶著同一個時間", async () => {
    const user = setupDirect({ status: "DRAFT" });
    fetchMock.mockImplementationOnce(async () => reply({ id: "p1", updatedAt, publishedAt: FILLED, isPublic: true })).mockImplementation(async () => reply());
    await user.click(screen.getByRole("radio", { name: "已發佈" }));
    await user.click(screen.getByRole("button", { name: "預覽" }));
    await user.click(screen.getByRole("button", { name: "儲存並預覽" }));

    expect(await screen.findByText(/目前公開中。編輯會自動存成未發布的變更/)).toBeVisible();
    expect(screen.getByLabelText(TIME)).toHaveValue(FILLED_INPUT);
    await expectNoAutosave();
    edit("摘要", "公開後再改");
    await waitFor(() => expect(calls("PUT")).toHaveLength(2), AUTOSAVE);
    expect(bodyOf(calls("PUT")[1]!).content).toMatchObject({ excerpt: "公開後再改", publishedAt: FILLED });
  });

  it("編輯期間由別處公開並填入時間，接續編輯時不把時間清空", async () => {
    fetchMock.mockImplementationOnce(async () => reject(409, "這篇內容目前公開中", { "x-published-at": FILLED }, "POST_PUBLIC"))
      .mockImplementation(async () => reply());
    const user = setupDirect({ status: "DRAFT" });
    edit("標題", "我的修改");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    await waitFor(() => expect(calls("PUT")).toHaveLength(2), AUTOSAVE);
    expect(bodyOf(calls("PUT")[1]!).content).toMatchObject({ title: "我的修改", publishedAt: FILLED });
    expect(screen.getByLabelText(TIME)).toHaveValue(FILLED_INPUT);
  });

  it("儲存後仍未公開時維持直接儲存；儲存期間又有輸入就不離開頁面", async () => {
    const user = setupDirect({ status: "DRAFT" });
    let finish!: (response: Response) => void;
    fetchMock.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    edit("標題", "第一次");
    await user.click(screen.getByRole("button", { name: "儲存" }));
    edit("標題", "儲存期間又改");
    finish(Response.json({ success: true, data: { id: "p1", updatedAt, isPublic: false } }));
    expect(await screen.findByText("儲存成功")).toBeVisible();
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByText(/目前公開中/)).toBeNull();
    expect(screen.getByLabelText("標題")).toHaveValue("儲存期間又改");
  });

  it("編輯期間排程已到而公開，輸入自動存成未發布的變更，以載入時的版本為基準", async () => {
    fetchMock.mockImplementationOnce(async () => reject(409, "這篇內容目前公開中", {}, "POST_PUBLIC")).mockImplementation(async () => reply());
    const user = setupDirect({ status: "SCHEDULED", publishedAt: "2026-12-31T00:00" });
    expect(screen.getByRole("checkbox", { name: /精選文章/ })).toBeVisible();
    edit("標題", "排程中的修改");
    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByText(/已經公開.*輸入.*未發布的變更/)).toBeVisible();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), AUTOSAVE);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/posts/p1", URL]);
    expect(bodyOf(fetchMock.mock.calls[1]!)).toMatchObject({ revision: 0, publicRevision: Date.parse(updatedAt), content: { title: "排程中的修改" } });
    expect(screen.getByLabelText("標題")).toHaveValue("排程中的修改");
    expect(push).not.toHaveBeenCalled();
  });

  it("排程到期公開後改選草稿並儲存，以錯誤說明草稿沒有套用與下架方式，輸入仍存成變更", async () => {
    fetchMock.mockImplementationOnce(async () => reject(409, "這篇內容目前公開中", {}, "POST_PUBLIC")).mockImplementation(async () => reply());
    const user = setupDirect({ status: "SCHEDULED", publishedAt: "2026-12-31T00:00" });
    edit("標題", "下架前的修改");
    await user.click(screen.getByRole("radio", { name: "草稿" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));

    const alert = await screen.findByText(/仍在公開中.*「草稿」沒有套用.*改回草稿/);
    expect(alert.closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "改回草稿" })).toBeEnabled();
    expect(await screen.findByText("變更已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(screen.getByLabelText("標題")).toHaveValue("下架前的修改");
  });

  it("版本衝突時重新載入須先確認，並提醒先複製輸入", async () => {
    fetchMock.mockImplementation(async () => reject(409, "文章已被其他人更新", {}, "VERSION_CONFLICT"));
    const user = setupDirect({ status: "DRAFT" });
    edit("標題", "我的修改");
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await user.click(await screen.findByRole("button", { name: "重新載入最新版本" }));
    expect(screen.getByRole("dialog", { name: "重新載入最新版本" })).toHaveTextContent(/載入對方.*版本.*輸入會遺失.*先複製/);
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.getByLabelText("標題")).toHaveValue("我的修改");
  });

  it("殘留的變更可看到最後編輯者，確認後捨棄，畫面上的輸入不受影響", async () => {
    fetchMock.mockImplementation(async () => reply(null));
    const user = setupDirect({ status: "DRAFT" }, { leftoverDraft: meta });
    expect(screen.getByText(/公開期間留下.*未發布的變更.*阿明/)).toBeVisible();
    edit("標題", "草稿的修改");
    await user.click(screen.getByRole("button", { name: "捨棄殘留的變更" }));
    expect(fetchMock.mock.calls.filter(([, options]) => options.method === "DELETE")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "確認捨棄" }));
    await waitFor(() => expect(screen.queryByText(/公開期間留下/)).toBeNull());
    const [call] = fetchMock.mock.calls.filter(([, options]) => options.method === "DELETE");
    expect(call![0]).toBe(URL);
    expect(bodyOf(call!)).toEqual({ revision: 4 });
    expect(screen.getByLabelText("標題")).toHaveValue("草稿的修改");
    // 按鈕隨提示消失，焦點移到結果而不是頁面開頭
    expect(screen.getByText("已捨棄殘留的變更")).toHaveFocus();
  });

  it("改回草稿並重新載入後，以狀態訊息告知並移動焦點，之後開啟不再顯示", async () => {
    leaveReloadNotice("已改回草稿，訪客看不到這篇文章");
    setupDirect({ status: "DRAFT" });
    const message = await screen.findByText("已改回草稿，訪客看不到這篇文章");
    expect(message).toHaveAttribute("role", "status");
    expect(message).toHaveFocus();
    cleanup();
    setupDirect({ status: "DRAFT" });
    expect(screen.queryByText(/已改回草稿/)).toBeNull();
  });

  it("有殘留的變更時不能直接公開並說明原因，捨棄後才送出", async () => {
    fetchMock.mockImplementation(async (_url, { method }) => (method === "DELETE" ? reply(null) : reply({ id: "p1", updatedAt, isPublic: true })));
    const user = setupDirect({ status: "DRAFT" }, { leftoverDraft: meta });
    await user.click(screen.getByRole("radio", { name: "已發佈" }));
    await user.click(screen.getByRole("button", { name: "儲存" }));
    expect(await screen.findByText(/公開前.*捨棄殘留的變更/)).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "捨棄殘留的變更" }));
    await user.click(screen.getByRole("button", { name: "確認捨棄" }));
    await waitFor(() => expect(screen.queryByText(/公開期間留下/)).toBeNull());
    await user.click(screen.getByRole("button", { name: "儲存" }));
    expect(await screen.findByText(/目前公開中。編輯會自動存成未發布的變更/)).toBeVisible();
  });

  it("有殘留變更的文章在編輯期間由別處公開時，停止儲存並要求重新載入，不接續殘留的變更", async () => {
    fetchMock.mockImplementation(async () => reject(409, "這篇內容目前公開中", {}, "POST_PUBLIC"));
    const user = setupDirect({ status: "DRAFT" }, { leftoverDraft: meta });
    edit("標題", "我的修改");
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await user.click(await screen.findByRole("button", { name: "重新載入最新版本" }));
    expect(screen.getByRole("dialog", { name: "重新載入最新版本" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByText(/編輯會自動存成未發布的變更/)).toBeNull();
    expect(screen.getByLabelText("標題")).toHaveValue("我的修改");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
