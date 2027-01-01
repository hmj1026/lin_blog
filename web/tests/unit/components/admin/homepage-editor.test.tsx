import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { HomepageEditor } from "@/components/admin/homepage/homepage-editor";
import { DEFAULT_HOMEPAGE, type Homepage } from "@/modules/site-appearance/domain/homepage";
import { defaultArrangement } from "@/modules/site-appearance/domain/layout-content";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));

// jsdom 沒有捲動
Element.prototype.scrollIntoView = () => {};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const posts = ["甲", "乙", "丙", "丁"].map(title => ({ id: title, title }));
const categories = [{ id: "life", name: "旅遊", purpose: "LIFE" as const, active: true },
  { id: "old", name: "舊分類", purpose: "PROFESSIONAL" as const, active: false }];
const AUTOSAVE = { timeout: 3000 };

const ok = (data: unknown) => Response.json({ success: true, data });
const fail = (status: number, message: string) => Response.json({ success: false, message }, { status });
const saved = (revision: number) => ok({ revision, editorName: "小編", updatedAt: "2026-12-24T00:00:00.000Z" });

/** 依序回應每次請求。 */
function server(...responses: Array<Response | Promise<Response>>) {
  const send = vi.fn();
  for (const response of responses) send.mockReturnValueOnce(Promise.resolve(response));
  vi.stubGlobal("fetch", send);
  return send;
}
const bodyOf = (send: ReturnType<typeof server>, call: number) => JSON.parse(send.mock.calls[call][1].body);

/** 以生活分類和未公開文章模擬既有選取項目。 */
function setup({ initial = structuredClone(DEFAULT_HOMEPAGE), draft = null as null | Homepage, canPublish = true, canUpload = false } = {}) {
  render(<UploadPermissionProvider canUpload={canUpload}>
    <HomepageEditor initial={initial} canPublish={canPublish} publicRevision={3}
    draft={draft && { content: draft, revision: 5, editorName: "阿明", updatedAt: new Date() }}
    categories={categories} posts={[{ id: "draft", title: "草稿標題", readable: false }]} />
  </UploadPermissionProvider>);
  return userEvent.setup();
}

/** 展開一個區塊；同時只有一個區塊展開。 */
const openSection = (name: string) => fireEvent.click(screen.getByRole("button", { name: `編輯${name}` }));

const heroTitle = () => screen.getByLabelText("主視覺標題");
const type = (value: string) => fireEvent.change(heroTitle(), { target: { value } });

describe("首頁草稿編輯", () => {
  it("排序、開關與文案停止編輯後自動儲存到草稿，略過空白連結列", async () => {
    const send = server(saved(1));
    const user = setup();
    screen.getByLabelText("上移編輯精選").focus();
    await user.keyboard("{Enter}");
    expect(screen.getByLabelText("下移編輯精選")).toHaveFocus();
    await user.click(screen.getByLabelText("顯示編輯精選"));
    openSection("編輯精選");
    await user.clear(screen.getByLabelText("編輯精選標題"));
    openSection("最新文章");
    await user.clear(screen.getByDisplayValue("所有文章"));
    expect(screen.getByText("尚未儲存")).toBeVisible();

    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe("/api/page-drafts/homepage");
    expect(send.mock.calls[0][1].method).toBe("PUT");
    const { content, revision, publicRevision } = bodyOf(send, 0);
    expect({ revision, publicRevision }).toEqual({ revision: 0, publicRevision: 3 });
    expect(content.sections[0]).toMatchObject({ key: "featured", enabled: false, title: "" });
    expect(content.sections[3].links).toEqual([]);
    expect(screen.getByText("有未發布的變更")).toBeVisible();
    expect(screen.getByText(/最後編輯者：小編/)).toBeVisible();
  });

  it("導覽項目排序會儲存新順序，並以即時訊息告知位置", async () => {
    const send = server(saved(1));
    const user = setup();
    await user.click(screen.getByLabelText("上移服務項目"));
    expect(screen.getByLabelText("下移服務項目")).toHaveFocus();
    expect(screen.getByText("服務項目已移至第 1 位，共 6 位")).toHaveAttribute("aria-live", "polite");
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(bodyOf(send, 0).content.navItems.map(({ key }: { key: string }) => key).slice(0, 2)).toEqual(["services", "blog"]);
  });

  it("加入服務項目前儲存的草稿，編輯時補上關閉的服務項目", () => {
    const draft = structuredClone(DEFAULT_HOMEPAGE);
    draft.navItems = draft.navItems.filter(({ key }) => key !== "services");
    setup({ draft });
    expect(screen.getByRole("checkbox", { name: "顯示/services" })).not.toBeChecked();
  });

  const layoutContent = {
    layout: "EDITORIAL" as const,
    // 與預設編排不同，才算自己改過
    arrangements: { V9: { ...defaultArrangement("V9"), options: { showLatest: !defaultArrangement("V9").options.showLatest } } },
    sectionExtras: { hero: { focus: { x: 10, y: 20 } } },
    placements: { life: { image: "/api/files/a", alt: "海邊", focus: { x: 50, y: 50 } } },
  };

  it("儲存時帶回草稿裡的版型欄位，發布後不再帶", async () => {
    const send = server(saved(6), ok({ publicRevision: 4 }), saved(7));
    const user = setup({ draft: { ...structuredClone(DEFAULT_HOMEPAGE), ...layoutContent } });
    openSection("主視覺");
    type("改過的標題");
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(bodyOf(send, 0).content).toMatchObject(layoutContent);

    await user.click(screen.getByRole("button", { name: "發布" }));
    await screen.findByText("已發布");
    type("再改一次");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(3), AUTOSAVE);
    for (const key of Object.keys(layoutContent)) expect(bodyOf(send, 2).content).not.toHaveProperty(key);
  });

  it("草稿沒有版型欄位時儲存不帶", async () => {
    const send = server(saved(6));
    setup({ draft: structuredClone(DEFAULT_HOMEPAGE) });
    openSection("主視覺");
    type("改過的標題");
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    for (const key of Object.keys(layoutContent)) expect(bodyOf(send, 0).content).not.toHaveProperty(key);
  });

  it("區塊排序後以即時訊息告知位置", async () => {
    server(saved(1));
    const user = setup();
    await user.click(screen.getByLabelText("上移編輯精選"));
    expect(screen.getByText("編輯精選已移至第 1 位，共 7 位")).toHaveAttribute("aria-live", "polite");
  });

  it("儲存進行中即使改回原內容，離開前仍提醒", async () => {
    let finish!: (response: Response) => void;
    server(new Promise<Response>(resolve => { finish = resolve; }), saved(2));
    setup();
    type("新");
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1), AUTOSAVE);
    type("");
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    await act(async () => finish(saved(1)));
  });

  it("預覽重新載入完成前再次更新，仍回到原捲動位置", async () => {
    server(saved(1), saved(2));
    setup();
    const frame = screen.getByTitle<HTMLIFrameElement>("草稿預覽");
    const view = { scrollY: 240, scrollTo: vi.fn(), location: { href: frame.src, reload: vi.fn() } };
    Object.defineProperty(frame, "contentWindow", { configurable: true, value: view });
    type("一");
    await waitFor(() => expect(view.location.reload).toHaveBeenCalledTimes(1), AUTOSAVE);
    view.scrollY = 0;
    type("二");
    await waitFor(() => expect(view.location.reload).toHaveBeenCalledTimes(2), AUTOSAVE);
    fireEvent.load(frame);
    expect(view.scrollTo).toHaveBeenCalledWith(0, 240);
  });

  it("主視覺與關於的圖片欄位標示 1:1 建議尺寸", () => {
    setup({ canUpload: true });
    for (const name of ["主視覺", "關於"]) {
      openSection(name);
      expect(within(screen.getByRole("region", { name })).getByText(/建議尺寸 1080×1080（1:1）/)).toBeVisible();
    }
  });

  it("站外圖片網址不載入預覽，仍可移除", async () => {
    server(saved(1));
    const initial = structuredClone(DEFAULT_HOMEPAGE);
    initial.sections[0].image = "https://tracker.example/x.png";
    initial.sections.find(({ key }) => key === "about")!.image = "/api/files/abc";
    const user = setup({ initial });
    openSection("關於");
    expect(screen.getByRole("img", { name: "封面預覽" })).toHaveAttribute("src", "/api/files/abc");
    openSection("主視覺");
    expect(screen.queryByRole("img", { name: "封面預覽" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "移除封面" }));
    expect(screen.getByLabelText("主視覺圖片網址")).toHaveValue("");
  });

  it("沒有變更時不建立草稿", async () => {
    vi.useFakeTimers();
    const send = server();
    render(<HomepageEditor initial={structuredClone(DEFAULT_HOMEPAGE)} draft={null} publicRevision={0} canPublish categories={[]} posts={[]} />);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByText("有未發布的變更")).toBeNull();
    vi.useRealTimers();
  });

  it("載入既有草稿並標示最後編輯者", () => {
    const draft = structuredClone(DEFAULT_HOMEPAGE);
    draft.sections[0].title = "草稿中";
    setup({ draft });
    expect(heroTitle()).toHaveValue("草稿中");
    expect(screen.getByText("有未發布的變更")).toBeVisible();
    expect(screen.getByText(/最後編輯者：阿明/)).toBeVisible();
  });

  it("儲存失敗時保留輸入、離開前提醒，可以重試", async () => {
    const send = server(fail(500, "無法寫入"), saved(1));
    const user = setup();
    type("保留我");
    expect(await screen.findByText("無法寫入", {}, AUTOSAVE)).toBeVisible();
    expect(heroTitle()).toHaveValue("保留我");
    expect(screen.getByText("尚未儲存")).toBeVisible();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);

    await user.click(screen.getByRole("button", { name: "重試" }));
    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    expect(bodyOf(send, 1).content.sections[0].title).toBe("保留我");
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
  });

  it("超過限流時以中文說明並延後自動重試，期間的編輯不觸發重送", async () => {
    vi.useFakeTimers();
    const send = server(fail(429, "Too many requests"), saved(1));
    render(<HomepageEditor initial={structuredClone(DEFAULT_HOMEPAGE)} draft={null} publicRevision={0} canPublish categories={[]} posts={[]} />);
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    type("第一版");
    await wait(1100);
    expect(screen.getByRole("alert")).toHaveTextContent("儲存次數過多，稍後會自動重試");
    expect(screen.queryByText("Too many requests")).toBeNull();
    type("第二版");
    await wait(20_000);
    expect(send).toHaveBeenCalledTimes(1);

    await wait(11_000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(bodyOf(send, 1).content.sections[0].title).toBe("第二版");
    expect(screen.getByText("草稿已儲存")).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("同時只送出一個請求，期間的輸入不遺失並接著儲存", async () => {
    let finish!: (response: Response) => void;
    const send = server(new Promise<Response>(resolve => { finish = resolve; }), saved(2));
    setup();
    type("第一版");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1), AUTOSAVE);
    type("第二版");
    await new Promise(resolve => setTimeout(resolve, 1200));
    expect(send).toHaveBeenCalledTimes(1);
    expect(heroTitle()).toBeEnabled();
    await act(async () => finish(saved(1)));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2), AUTOSAVE);
    expect(bodyOf(send, 1)).toMatchObject({ revision: 1 });
    expect(bodyOf(send, 1).content.sections[0].title).toBe("第二版");
    expect(heroTitle()).toHaveValue("第二版");
  });

  it("其他人已修改時不覆蓋，可選擇以自己的內容取代", async () => {
    const send = server(fail(412, "草稿已被其他人修改、發布或捨棄"), ok({ revision: 9 }), saved(10));
    const user = setup();
    type("我的版本");
    expect(await screen.findByText(/草稿已被其他人修改/, {}, AUTOSAVE)).toBeVisible();
    expect(screen.getByRole("button", { name: "載入最新草稿" })).toBeVisible();
    type("我的版本二");
    await new Promise(resolve => setTimeout(resolve, 1200));
    expect(send).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "以我的內容取代" }));
    await user.click(screen.getByRole("button", { name: "確認取代" }));
    expect(await screen.findByText("草稿已儲存", {}, AUTOSAVE)).toBeVisible();
    // 取代他人草稿時仍送出自己載入時看到的公開版本
    expect(bodyOf(send, 2)).toMatchObject({ revision: 9, publicRevision: 3 });
    expect(bodyOf(send, 0)).toMatchObject({ publicRevision: 3 });
    expect(bodyOf(send, 2).content.sections[0].title).toBe("我的版本二");
  });

  it("載入最新草稿須先確認，確認後放棄自己的輸入並重新載入", async () => {
    const send = server(fail(412, "草稿已被其他人修改"));
    const user = setup();
    type("我的版本");
    await user.click(await screen.findByRole("button", { name: "載入最新草稿" }, AUTOSAVE));
    const dialog = screen.getByRole("dialog", { name: "載入最新草稿" });
    expect(dialog).toHaveTextContent(/遺失.*先複製/);
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    await user.click(within(dialog).getByRole("button", { name: "載入最新草稿" }));
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("發布草稿；公開內容已更新時先確認", async () => {
    const changed = Response.json({ success: false, message: "發布會取代較新的公開內容" }, { status: 428, headers: { "X-Public-Revision": "12" } });
    const send = server(changed, ok({ publicRevision: 13 }));
    const user = userEvent.setup();
    const props = {
      initial: structuredClone(DEFAULT_HOMEPAGE), canPublish: true, publicRevision: 3, categories: [], posts: [],
      draft: { content: structuredClone(DEFAULT_HOMEPAGE), revision: 5, editorName: "阿明", updatedAt: new Date() },
    };
    const { rerender } = render(<HomepageEditor {...props} />);
    refresh.mockImplementationOnce(() => rerender(<HomepageEditor {...props} publicRevision={12} />));
    await user.click(screen.getByRole("button", { name: "發布" }));
    const dialog = await screen.findByRole("dialog", { name: "公開內容已更新" });
    expect(dialog).toHaveTextContent("你的草稿和目前公開的內容相同，發布不會改變公開內容");
    await user.click(screen.getByRole("button", { name: "仍要發布" }));
    await waitFor(() => expect(screen.getByText("已發布")).toHaveFocus());
    expect(send.mock.calls[0][0]).toBe("/api/page-drafts/homepage/publish");
    expect(bodyOf(send, 0)).toEqual({ revision: 5, publicRevision: 3 });
    expect(bodyOf(send, 1)).toEqual({ revision: 5, publicRevision: 3, confirm: 12 });
    expect(screen.queryByText("有未發布的變更")).toBeNull();
    expect(screen.getByRole("button", { name: "發布" })).toBeDisabled();
  });

  describe("頁面開關", () => {
    const open = { ...structuredClone(DEFAULT_HOMEPAGE), showBlogLink: true, showAbout: true, showCases: true };
    const about = () => screen.getByRole("checkbox", { name: "關於我：公開頁面並顯示在導覽" });
    const blog = () => screen.getByRole("checkbox", { name: "文章總覽：顯示在導覽" });
    const cases = () => screen.getByRole("checkbox", { name: "實戰案例：公開案例頁" });
    const publish = () => screen.getByRole("button", { name: "發布" });

    it("與區塊一起自動儲存到草稿，關閉案例頁時立即說明精選案例不顯示", async () => {
      const send = server(saved(1));
      const user = setup({ initial: open });
      await user.click(blog());
      await user.click(cases());
      openSection("精選案例");
      expect(screen.getByText(/案例頁已關閉/)).toBeVisible();

      await screen.findByText("草稿已儲存", {}, AUTOSAVE);
      expect(send.mock.calls[0][0]).toBe("/api/page-drafts/homepage");
      expect(bodyOf(send, 0).content).toMatchObject({ showBlogLink: false, showAbout: true, showCases: false });
    });

    it("會關閉公開頁面時，發布前列出 404 的頁面；取消不送出", async () => {
      const send = server(ok({ publicRevision: 4 }));
      const user = setup({ initial: open, draft: { ...open, showAbout: false, showCases: false } });
      await user.click(publish());
      const dialog = screen.getByRole("dialog", { name: "發布會改變頁面是否公開" });
      expect(dialog).toHaveTextContent("「關於我」（/about）會回應 404");
      expect(dialog).toHaveTextContent("「實戰案例」的列表與內頁會回應 404");
      await user.click(within(dialog).getByRole("button", { name: "取消" }));
      expect(send).not.toHaveBeenCalled();

      await user.click(publish());
      await user.click(screen.getByRole("button", { name: "確認發布" }));
      await waitFor(() => expect(screen.getByText("已發布")).toHaveFocus());
      expect(send).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog", { name: "發布會改變頁面是否公開" })).toBeNull();
      // 側欄標記與公開值由伺服器端重新產生
      expect(refresh).toHaveBeenCalled();
    });

    it("草稿會開啟原本關閉的頁面時，發布前說明會公開", async () => {
      const user = setup({ initial: { ...open, showAbout: false }, draft: open });
      await user.click(publish());
      expect(screen.getByRole("dialog", { name: "發布會改變頁面是否公開" })).toHaveTextContent("「關於我」（/about）會公開");
    });

    it("其他人剛開啟頁面時，重新讀取公開的值並在取代確認中說明會關閉", async () => {
      server(Response.json({ success: false, message: "公開內容已經更新" }, { status: 428, headers: { "x-public-revision": "9" } }));
      const closed = { ...open, showAbout: false };
      const props = {
        canPublish: true, publicRevision: 3, categories: [], posts: [],
        draft: { content: closed, revision: 5, editorName: "阿明", updatedAt: new Date() },
      };
      const { rerender } = render(<HomepageEditor {...props} initial={closed} />);
      refresh.mockImplementationOnce(() => rerender(<HomepageEditor {...props} initial={open} publicRevision={9} />));
      await userEvent.click(publish());

      expect(await screen.findByRole("dialog", { name: "公開內容已更新" })).toHaveTextContent("「關於我」（/about）會回應 404");
    });

    it.each([
      ["只隱藏文章總覽", open, { ...open, showBlogLink: false }],
      ["頁面原本就關閉", { ...open, showAbout: false }, { ...open, showAbout: false }],
    ])("%s時不需確認", async (_name, initial, draft) => {
      const send = server(ok({ publicRevision: 4 }));
      const user = setup({ initial, draft });
      await user.click(publish());
      await waitFor(() => expect(screen.getByText("已發布")).toHaveFocus());
      expect(send).toHaveBeenCalledTimes(1);
    });
  });

  describe("點選預覽畫面", () => {
    const pick = (target: string) => act(() => {
      const source = document.querySelector<HTMLIFrameElement>("iframe[title='草稿預覽']")!.contentWindow;
      window.dispatchEvent(new MessageEvent("message", { source, origin: window.location.origin, data: { type: "homepage-preview:select", target } }));
    });

    it("展開該區塊並移到它的編輯按鈕，再點一次不會收合", () => {
      setup();
      pick("latest");
      expect(screen.getByLabelText("最新文章標題")).toBeVisible();
      expect(screen.getByRole("button", { name: "收合最新文章" })).toHaveFocus();
      pick("latest");
      expect(screen.getByLabelText("最新文章標題")).toBeVisible();
      pick("hero");
      expect(heroTitle()).toBeVisible();
      expect(screen.getByLabelText("最新文章標題")).not.toBeVisible();
    });

    it("點頁首或頁尾移到對應的開關", () => {
      setup();
      pick("header");
      expect(document.activeElement).toHaveTextContent("導覽項目");
      pick("footer");
      expect(document.activeElement).toHaveTextContent("頁尾");
    });

    it("在預覽畫面點選時切回編輯", async () => {
      const user = setup();
      const views = within(screen.getByRole("group", { name: "編輯或預覽" }));
      await user.click(views.getByRole("button", { name: "預覽" }));
      pick("hero");
      expect(views.getByRole("button", { name: "編輯" })).toHaveAttribute("aria-pressed", "true");
    });
  });

  it("搜尋入口、社群連結與頁尾電子報的開關隨草稿儲存", async () => {
    const send = server(saved(1));
    const user = setup();
    for (const name of ["搜尋入口：顯示在頁首", "社群連結：顯示在頁尾", "電子報訂閱：顯示在頁尾"]) {
      expect(screen.getByRole("checkbox", { name })).toBeChecked();
      await user.click(screen.getByRole("checkbox", { name }));
    }
    await screen.findByText("草稿已儲存", {}, AUTOSAVE);
    expect(bodyOf(send, 0).content).toMatchObject({ showSearchEntry: false, showFooterSocial: false, showFooterNewsletter: false });
  });

  it("電子報總開關關閉時，說明開啟頁尾訂閱也不會顯示", async () => {
    render(<HomepageEditor initial={DEFAULT_HOMEPAGE} canPublish publicRevision={0} draft={null} categories={[]} posts={[]} newsletterClosed />);
    expect(screen.getByText(/總開關目前關閉/)).toBeVisible();
    await userEvent.click(screen.getByRole("checkbox", { name: "電子報訂閱：顯示在頁尾" }));
    expect(screen.queryByText(/總開關目前關閉/)).toBeNull();
  });

  it("尚未填完時發布被拒絕並列出欄位", async () => {
    server(fail(400, "首頁區塊「主視覺」連結 1文字：請填寫連結文字"));
    const user = setup({ draft: structuredClone(DEFAULT_HOMEPAGE) });
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("請填寫連結文字");
    // 草稿仍在，沒有因發布失敗被當成已發布
    expect(screen.getByRole("button", { name: "捨棄草稿" })).toBeVisible();
  });

  it("只有草稿權限時沒有發布按鈕，並說明需由管理者發布", () => {
    setup({ draft: structuredClone(DEFAULT_HOMEPAGE), canPublish: false });
    expect(screen.queryByRole("button", { name: "發布" })).toBeNull();
    expect(screen.getByText("發布需由管理者執行。")).toBeVisible();
    expect(screen.getByRole("button", { name: "捨棄草稿" })).toBeEnabled();
  });

  it("捨棄前說明無法復原，確認後刪除草稿", async () => {
    const send = server(ok(null));
    const user = setup({ draft: structuredClone(DEFAULT_HOMEPAGE) });
    await user.click(screen.getByRole("button", { name: "捨棄草稿" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("無法復原");
    await user.click(screen.getByRole("button", { name: "確認捨棄" }));
    expect(send.mock.calls[0][1].method).toBe("DELETE");
    expect(bodyOf(send, 0)).toEqual({ revision: 5 });
  });

  it("儲存進行中不可確認捨棄，完成後以最新修訂號捨棄", async () => {
    let finish!: (response: Response) => void;
    const send = server(new Promise<Response>(resolve => { finish = resolve; }), ok(null));
    const user = setup({ draft: structuredClone(DEFAULT_HOMEPAGE) });
    type("修改中");
    await user.click(screen.getByRole("button", { name: "捨棄草稿" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1), AUTOSAVE);
    expect(screen.getByRole("button", { name: "確認捨棄" })).toBeDisabled();

    await act(async () => finish(saved(6)));
    await user.click(screen.getByRole("button", { name: "確認捨棄" }));
    expect(send.mock.calls[1][1].method).toBe("DELETE");
    expect(bodyOf(send, 1)).toEqual({ revision: 6 });
  });

  it("儲存成功後才更新預覽並維持捲動位置，可切換寬度與版型", async () => {
    server(saved(1));
    const user = setup();
    const frame = screen.getByTitle<HTMLIFrameElement>("草稿預覽");
    expect(frame).toHaveAttribute("src", "/admin/preview/homepage?layout=EDITORIAL");
    const view = { scrollY: 240, scrollTo: vi.fn(), location: { href: frame.src, reload: vi.fn() } };
    Object.defineProperty(frame, "contentWindow", { configurable: true, value: view });
    type("新標題");
    expect(view.location.reload).not.toHaveBeenCalled();
    await waitFor(() => expect(view.location.reload).toHaveBeenCalledTimes(1), AUTOSAVE);
    fireEvent.load(frame);
    expect(view.scrollTo).toHaveBeenCalledWith(0, 240);

    expect(frame).toHaveStyle({ width: "1280px" });
    await user.click(screen.getByRole("button", { name: "手機" }));
    expect(frame).toHaveStyle({ width: "390px" });
  });

  it("保留並可移除失效的分類與文章，並說明精選不足三篇", () => {
    server(saved(1));
    const initial = structuredClone(DEFAULT_HOMEPAGE);
    initial.sections[1].postIds = ["失效"];
    initial.sections[2].categoryIds = ["life"];
    setup({ initial });
    openSection("編輯精選");
    expect(screen.getByText("已不存在的文章")).toBeVisible();
    expect(screen.getByText("沒有可公開的精選文章，前台不會顯示這個區塊。")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "移除已不存在的文章" }));
    openSection("知識主題");
    fireEvent.click(screen.getByRole("button", { name: "移除旅遊" }));
    expect(screen.queryByText("目前不會顯示")).toBeNull();
  });

  describe("更換精選文章", () => {
    /** 三篇精選，第二篇有專用封面。 */
    function fullSetup(ids = ["甲", "乙", "丙"]) {
      const send = vi.fn().mockImplementation(async (url: string) => (
        url.startsWith("/api/page-drafts") ? saved(1) : ok({ items: posts, totalPages: 1 })
      ));
      vi.stubGlobal("fetch", send);
      const initial = structuredClone(DEFAULT_HOMEPAGE);
      Object.assign(initial.sections[1], { postIds: ids, coverOverrides: ids.includes("乙") ? [{ postId: "乙", image: "/api/files/b", imageAlt: "舊封面" }] : [] });
      render(<HomepageEditor initial={initial} draft={null} publicRevision={3} canPublish categories={[]}
        posts={posts.map((post) => ({ ...post, readable: true }))} />);
      openSection("編輯精選");
      const featured = async () => {
        await screen.findByText("草稿已儲存", {}, AUTOSAVE);
        const [, init] = send.mock.calls.find(([url]) => url.startsWith("/api/page-drafts"))!;
        return JSON.parse(init.body).content.sections[1];
      };
      return { user: userEvent.setup(), send, featured };
    }

    it("滿三篇時可直接更換第二篇，其他位置不變並清除舊的專用封面", async () => {
      const { user, send, featured } = fullSetup();
      expect(screen.getByText(/已滿三篇。要換文章請按「更換文章」/)).toBeVisible();
      expect(screen.queryByRole("button", { name: "加入文章" })).toBeNull();

      await user.click(screen.getByRole("button", { name: "更換文章：乙" }));
      const picker = within(screen.getByRole("group", { name: "更換乙" }));
      // 不必先輸入關鍵字就有文章可選；已選的不可重複
      expect(await picker.findByRole("button", { name: "已選甲" })).toBeDisabled();
      expect(send).toHaveBeenCalledWith("/api/site-appearance/featured-posts?query=&page=1");
      await user.type(picker.getByLabelText("文章關鍵字"), "測試{Enter}");
      expect(send).toHaveBeenCalledWith("/api/site-appearance/featured-posts?query=%E6%B8%AC%E8%A9%A6&page=1");
      await user.click(await picker.findByRole("button", { name: "選擇丁" }));

      expect(screen.queryByRole("group", { name: "更換乙" })).toBeNull();
      expect(screen.getByRole("button", { name: "更換文章：丁" })).toHaveFocus();
      expect(await featured()).toMatchObject({ postIds: ["甲", "丁", "丙"], coverOverrides: [] });
    });

    it("更換其他文章時保留既有的專用封面", async () => {
      const { user, featured } = fullSetup();
      await user.click(screen.getByRole("button", { name: "更換文章：甲" }));
      await user.click(await screen.findByRole("button", { name: "選擇丁" }));
      const saved = await featured();
      expect(saved.postIds).toEqual(["丁", "乙", "丙"]);
      expect(saved.coverOverrides).toHaveLength(1);
    });

    it("未滿三篇時可加入，取消後焦點回到原按鈕", async () => {
      const { user, featured } = fullSetup(["甲", "丙"]);
      expect(screen.getByText("精選文章不足三篇，目前只會顯示 2 篇。")).toBeVisible();
      await user.click(screen.getByRole("button", { name: "加入文章" }));
      await user.click(within(screen.getByRole("group", { name: "加入文章" })).getByRole("button", { name: "取消" }));
      expect(screen.getByRole("button", { name: "加入文章" })).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "加入文章" }));
      await user.click(await screen.findByRole("button", { name: "選擇乙" }));
      expect(screen.getByRole("button", { name: "更換文章：乙" })).toHaveFocus();
      expect(screen.queryByText(/精選文章不足三篇/)).toBeNull();
      expect((await featured()).postIds).toEqual(["甲", "丙", "乙"]);
    });

    it("清單還在載入時就能搜尋，較慢回來的最新文章不蓋過搜尋結果", async () => {
      const { user, send } = fullSetup();
      let finishLatest!: (response: Response) => void;
      send.mockReturnValueOnce(new Promise<Response>((resolve) => { finishLatest = resolve; }));
      send.mockResolvedValueOnce(ok({ items: [{ id: "搜", title: "搜尋結果" }], totalPages: 1 }));
      await user.click(screen.getByRole("button", { name: "更換文章：乙" }));
      await user.type(screen.getByLabelText("文章關鍵字"), "搜尋{Enter}");
      expect(await screen.findByRole("button", { name: "選擇搜尋結果" })).toBeEnabled();
      await act(async () => finishLatest(ok({ items: posts, totalPages: 1 })));
      expect(screen.queryByRole("button", { name: "選擇丁" })).toBeNull();
    });

    it("翻到最後一頁後，焦點留在文章清單", async () => {
      const { user, send } = fullSetup();
      send.mockResolvedValueOnce(ok({ items: posts, totalPages: 2 }));
      send.mockResolvedValueOnce(ok({ items: [{ id: "戊", title: "戊" }], totalPages: 2 }));
      await user.click(screen.getByRole("button", { name: "更換文章：乙" }));
      await user.click(await screen.findByRole("button", { name: "下一頁" }));
      expect(await screen.findByRole("button", { name: "選擇戊" })).toBeEnabled();
      expect(screen.getByRole("list", { name: "文章清單" })).toHaveFocus();
    });

    it("文章清單讀取失敗時說明原因，可重新搜尋", async () => {
      const { user, send } = fullSetup();
      send.mockResolvedValueOnce(fail(500, "系統忙碌"));
      await user.click(screen.getByRole("button", { name: "更換文章：乙" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("系統忙碌");
      await user.click(screen.getByRole("button", { name: "搜尋文章" }));
      expect(await screen.findByRole("button", { name: "選擇丁" })).toBeEnabled();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  it.each([
    ["專用封面替代文字", (draft: Homepage) => Object.assign(draft.sections[1], { postIds: ["draft"], coverOverrides: [{ postId: "draft", image: "/api/files/a", imageAlt: "  " }] }), "草稿標題專用封面替代文字"],
    ["導覽名稱", (draft: Homepage) => Object.assign(draft.navItems[0], { label: "  " }), "/blog 導覽名稱"],
  ])("%s只填空白時同樣不送出發布並移到該欄位", async (_name, change, label) => {
    const send = server();
    const draft = structuredClone(DEFAULT_HOMEPAGE);
    change(draft);
    const user = setup({ draft });
    await user.click(screen.getByRole("button", { name: "發布" }));
    expect(screen.getByLabelText(new RegExp(label))).toHaveFocus();
    expect(send).not.toHaveBeenCalled();
  });

  it("區塊預設收合，一次只展開一個", () => {
    setup();
    expect(heroTitle()).not.toBeVisible();
    openSection("主視覺");
    expect(heroTitle()).toBeVisible();
    openSection("編輯精選");
    expect(heroTitle()).not.toBeVisible();
    expect(screen.getByLabelText("編輯精選標題")).toBeVisible();
    expect(screen.getByRole("button", { name: "收合編輯精選" })).toHaveAttribute("aria-expanded", "true");
  });

  it("必填欄位空白時不送出發布，切回編輯區、展開區塊並移到該欄位", async () => {
    const send = server();
    const draft = structuredClone(DEFAULT_HOMEPAGE);
    draft.sections[3].title = "  ";
    const user = setup({ draft });
    await user.click(screen.getByRole("button", { name: "預覽" }));
    await user.click(screen.getByRole("button", { name: "發布" }));
    const title = screen.getByLabelText("最新文章標題");
    expect(title).toBeVisible();
    expect(title).toHaveFocus();
    expect(screen.getByRole("button", { name: "編輯" })).toHaveAttribute("aria-pressed", "true");
    expect(send).not.toHaveBeenCalled();
  });

  it("隱藏的區塊與留空的主視覺不要求標題", () => {
    const draft = structuredClone(DEFAULT_HOMEPAGE);
    Object.assign(draft.sections[3], { title: "", enabled: false });
    setup({ draft });
    expect(screen.getByLabelText("最新文章標題")).not.toBeRequired();
    expect(heroTitle()).not.toBeRequired();
    type("有標題");
    expect(heroTitle()).toBeRequired();
  });

  it("導覽名稱空白與空白區塊會提示", async () => {
    server(saved(1));
    const user = setup();
    await user.clear(screen.getByDisplayValue("文章總覽"));
    expect(screen.getByText("導覽名稱必填")).toBeVisible();
    expect(screen.getAllByText("沒有任何文字或圖片，前台不會顯示這個區塊。")).toHaveLength(2);
  });

  it("未公開文章與停用分類保留名稱，失效分類不可勾選", () => {
    const initial = structuredClone(DEFAULT_HOMEPAGE);
    initial.sections[1].postIds = ["draft"];
    initial.sections[3].categoryIds = ["old", "missing"];
    setup({ initial });
    openSection("編輯精選");
    expect(screen.getByLabelText("移除草稿標題")).toBeVisible();
    openSection("最新文章");
    expect(screen.getByLabelText("移除舊分類")).toBeVisible();
    expect(screen.getByText("已不存在的分類")).toBeVisible();
    expect(screen.getAllByText("目前不會顯示")).toHaveLength(3);
    expect(screen.queryByRole("checkbox", { name: "舊分類" })).toBeNull();
    openSection("生活靈感");
    expect(screen.getAllByRole("checkbox", { name: "旅遊" })).toHaveLength(1);
  });

  describe("眉標、貼紙、專用封面與排除精選", () => {
    const region = (name: string) => within(screen.getByRole("region", { name }));
    /** 已選一篇精選的設定。 */
    function featuredSetup(coverOverrides: Homepage["sections"][number]["coverOverrides"] = [], initial = structuredClone(DEFAULT_HOMEPAGE)) {
      Object.assign(initial.sections[1], { postIds: ["draft"], coverOverrides });
      const user = setup({ initial });
      openSection("編輯精選");
      return user;
    }

    it("每個區塊都可填眉標，貼紙只出現在主視覺、編輯精選與最新文章", async () => {
      const send = server(saved(1));
      setup();
      for (const name of ["主視覺", "編輯精選", "知識主題", "最新文章", "關於", "生活靈感"]) {
        openSection(name);
        expect(region(name).getByLabelText("眉標")).toBeVisible();
        expect(region(name).queryByLabelText("貼紙文字") !== null).toBe(["主視覺", "編輯精選", "最新文章"].includes(name));
      }
      fireEvent.change(region("知識主題").getByLabelText("眉標"), { target: { value: "瀏覽主題" } });
      fireEvent.change(region("最新文章").getByLabelText("貼紙文字"), { target: { value: "剛出爐" } });
      await screen.findByText("草稿已儲存", {}, AUTOSAVE);
      expect(bodyOf(send, 0).content.sections[2].eyebrow).toBe("瀏覽主題");
      expect(bodyOf(send, 0).content.sections[3].sticker).toBe("剛出爐");
    });

    it("精選區可設定連結", async () => {
      const send = server(saved(1));
      setup();
      fireEvent.change(region("編輯精選").getByLabelText("文字"), { target: { value: "逛逛文章" } });
      fireEvent.change(region("編輯精選").getByLabelText("網址"), { target: { value: "/blog" } });
      await screen.findByText("草稿已儲存", {}, AUTOSAVE);
      expect(bodyOf(send, 0).content.sections[1].links).toEqual([{ label: "逛逛文章", href: "/blog" }]);
    });

    it("排除精選預設勾選，可關閉", async () => {
      const send = server(saved(1));
      const user = setup();
      openSection("最新文章");
      const box = region("最新文章").getByRole("checkbox", { name: "排除編輯精選" });
      expect(box).toBeChecked();
      await user.click(box);
      await screen.findByText("草稿已儲存", {}, AUTOSAVE);
      expect(bodyOf(send, 0).content.sections[3].excludeFeatured).toBe(false);
    });

    it("指定專用封面後要求替代文字，換圖時清空替代文字", async () => {
      const send = server(saved(1), saved(2));
      featuredSetup();
      const url = screen.getByLabelText("草稿標題專用封面圖片網址");
      fireEvent.change(url, { target: { value: "/api/files/a" } });
      const alt = screen.getByLabelText("草稿標題專用封面替代文字");
      expect(alt).toBeRequired();
      expect(screen.getByText("使用專用封面時，替代文字必填")).toBeVisible();
      fireEvent.change(alt, { target: { value: "首頁封面" } });
      expect(screen.queryByText("使用專用封面時，替代文字必填")).toBeNull();
      await screen.findByText("草稿已儲存", {}, AUTOSAVE);
      expect(bodyOf(send, 0).content.sections[1].coverOverrides).toEqual([{ postId: "draft", image: "/api/files/a", imageAlt: "首頁封面" }]);

      fireEvent.change(url, { target: { value: "/api/files/b" } });
      expect(screen.getByLabelText("草稿標題專用封面替代文字")).toHaveValue("");
    });

    it("站外的專用封面不載入預覽", () => {
      featuredSetup([{ postId: "draft", image: "https://tracker.example/x.png", imageAlt: "" }]);
      expect(screen.queryByRole("img", { name: "封面預覽" })).toBeNull();
    });

    it("移除精選文章時一併移除它的專用封面", async () => {
      const send = server(saved(1));
      const user = featuredSetup([{ postId: "draft", image: "/api/files/a", imageAlt: "封面" }]);
      await user.click(screen.getByRole("button", { name: "移除草稿標題" }));
      await screen.findByText("草稿已儲存", {}, AUTOSAVE);
      expect(bodyOf(send, 0).content.sections[1]).toMatchObject({ postIds: [], coverOverrides: [] });
    });

    it("舊草稿缺少新欄位仍可開啟，且不會自動改寫", async () => {
      vi.useFakeTimers();
      const send = server();
      const draft = structuredClone(DEFAULT_HOMEPAGE);
      for (const section of draft.sections) {
        Reflect.deleteProperty(section, "sticker");
        Reflect.deleteProperty(section, "coverOverrides");
        Reflect.deleteProperty(section, "excludeFeatured");
      }
      setup({ draft });
      await act(() => vi.advanceTimersByTimeAsync(3000));
      openSection("最新文章");
      expect(region("最新文章").getByRole("checkbox", { name: "排除編輯精選" })).toBeChecked();
      expect(send).not.toHaveBeenCalled();
    });
  });

  it("只在同列網址有內容時要求連結文字", async () => {
    server(saved(1), saved(2));
    const user = setup();
    openSection("關於");
    // 依序為主視覺兩列，編輯精選、最新文章、精選案例各一列，之後是「關於」兩列
    const label = screen.getAllByLabelText("文字")[6];
    await user.clear(label);
    expect(label).toBeRequired();
    expect(label).toBeInvalid();
    await user.clear(screen.getByDisplayValue("/collaboration"));
    expect(label).not.toBeRequired();
  });
});
