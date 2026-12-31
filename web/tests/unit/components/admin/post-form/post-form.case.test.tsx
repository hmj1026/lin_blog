import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminPostForm } from "@/components/admin/post-form";
import { preloadEditor } from "./preload-editor";
import { fetchMock, mockInitial } from "./fixtures";

vi.mock("next/navigation", async () => (await import("./mocks")).navigationMock);
vi.mock("@/components/admin/tiptap-editor", async () => (await import("./mocks")).tiptapEditorMock);
vi.mock("@/components/admin/post-form/cover-uploader", async () => (await import("./mocks")).coverUploaderMock);
vi.mock("@/components/admin/post-form/preview-modal", async () => (await import("./mocks")).previewModalMock);

const metric = { name: "觸及", value: "+804", period: "", basis: "", sourceNote: "內部", public: false };
const caseInitial = {
  ...mockInitial, slug: "demo", title: "案例標題", excerpt: "案例摘要", content: "<p>內文</p>", type: "CASE" as const,
  industryId: "i1", metrics: [metric], brandName: "客戶甲", brandPublic: false,
};
const industries = [{ id: "i1", name: "醫療服務" }, { id: "i2", name: "旅遊服務" }];

const show = (initial: object = {}, mode: "create" | "edit" = "edit") => render(
  <AdminPostForm mode={mode} postId={mode === "edit" ? "p1" : undefined} initial={{ ...caseInitial, ...initial }}
    categories={[]} tags={[]} industries={industries} />,
);
const preview = () => screen.getByRole("region", { name: "案例卡片預覽" });
const sent = () => JSON.parse(String(fetchMock.mock.calls.at(-1)![1].body));
const save = () => userEvent.click(screen.getByRole("button", { name: "儲存" }));
const confirm = (name: string) => userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));

describe("發佈時間未到的提示", () => {
  beforeAll(preloadEditor);
  const hint = /儲存後列為「已排程」/;

  it("已發佈且時間在未來才提示", async () => {
    show({ type: "ARTICLE", status: "PUBLISHED", publishedAt: "2999-01-01T00:00" });
    expect(screen.getByText(hint)).toBeVisible();

    await userEvent.click(screen.getByRole("radio", { name: "草稿" }));
    expect(screen.queryByText(hint)).toBeNull();
  });

  it("時間已過時不提示", () => {
    show({ type: "ARTICLE", status: "PUBLISHED", publishedAt: "2020-01-01T00:00" });
    expect(screen.queryByText(hint)).toBeNull();
  });

  it("排程中的文章選取「已發佈」", () => {
    show({ type: "ARTICLE", status: "SCHEDULED", publishedAt: "2999-01-01T00:00" });
    expect(screen.getByRole("radio", { name: "已發佈" })).toBeChecked();
  });
});

describe("案例編輯欄位", () => {
  beforeAll(preloadEditor);
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: {} }) });
  });

  it("發佈時間以台北時間送出，不受瀏覽器時區影響", async () => {
    vi.stubEnv("TZ", "America/New_York");
    show({ type: "ARTICLE", publishedAt: "2026-12-25T00:00:05" });
    await userEvent.type(screen.getByLabelText("摘要"), "補充");
    await save();

    expect(sent().publishedAt).toBe("2026-12-24T16:00:05.000Z");
  });

  it("文章不顯示產業與成果指標", () => {
    show({ type: "ARTICLE" });

    expect(screen.queryByLabelText("產業")).toBeNull();
    expect(screen.queryByRole("group", { name: "成果指標" })).toBeNull();
  });

  it("文章轉為案例時編輯器不重新掛載", async () => {
    show({ type: "ARTICLE" });
    const editor = screen.getByTestId("tiptap-editor");
    await userEvent.selectOptions(screen.getByLabelText("類型"), "CASE");
    await confirm("確認轉換");

    expect(screen.getByLabelText("產業")).toBeVisible();
    expect(screen.getByTestId("tiptap-editor")).toBe(editor);
  });

  it("卡片預覽隨摘要、產業與指標更新，並標示不公開的內容", async () => {
    show();
    expect(preview()).toHaveTextContent("醫療服務");
    expect(preview()).toHaveTextContent("觸及+804（不公開）");
    expect(preview()).toHaveTextContent("客戶甲（不公開）");

    await userEvent.selectOptions(screen.getByLabelText("產業"), "i2");
    await userEvent.clear(screen.getByLabelText("摘要"));
    await userEvent.type(screen.getByLabelText("摘要"), "新摘要");

    expect(preview()).toHaveTextContent("旅遊服務");
    expect(preview()).toHaveTextContent("新摘要");
  });

  it("新指標預設不公開，公開前提示確認授權並要求期間與口徑", async () => {
    show({ metrics: [] });
    await userEvent.click(screen.getByRole("button", { name: "新增指標" }));
    const toggle = screen.getByRole("checkbox", { name: "公開第 1 筆指標" });
    expect(toggle).not.toBeChecked();

    await userEvent.click(toggle);
    expect(screen.getByRole("dialog")).toHaveTextContent("授權");
    expect(toggle).not.toBeChecked();
    await confirm("確認公開");

    expect(toggle).toBeChecked();
    expect(screen.getByText("公開前請填寫名稱、數值、統計期間與口徑")).toBeVisible();
  });

  it("指標最多六筆，可調整順序並移除", async () => {
    show({ metrics: ["一", "二"].map((name) => ({ ...metric, name })) });

    await userEvent.click(screen.getByRole("button", { name: "下移第 1 筆指標" }));
    await save();
    expect(sent().metrics.map(({ name }: { name: string }) => name)).toEqual(["二", "一"]);

    for (let i = 0; i < 4; i++) await userEvent.click(screen.getByRole("button", { name: "新增指標" }));
    expect(screen.getByRole("button", { name: "新增指標" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "移除第 6 筆指標" }));
    expect(screen.getByRole("button", { name: "新增指標" })).toBeEnabled();
  });

  it("公開品牌名稱前提示授權與無法收回，取消則維持不公開", async () => {
    show();
    const toggle = screen.getByRole("checkbox", { name: "公開顯示品牌名稱" });

    await userEvent.click(toggle);
    expect(screen.getByRole("dialog")).toHaveTextContent("無法收回");
    await confirm("取消");
    expect(toggle).not.toBeChecked();

    await userEvent.click(toggle);
    await confirm("確認公開");
    expect(toggle).toBeChecked();
  });

  it("切換類型再切回，已填資料不遺失；儲存仍帶案例欄位", async () => {
    show();
    const type = screen.getByLabelText("類型");

    await userEvent.selectOptions(type, "ARTICLE");
    expect(screen.getByRole("dialog")).toHaveTextContent("/blog/demo");
    await confirm("確認轉換");
    await save();
    expect(sent()).toMatchObject({ type: "ARTICLE", industryId: "i1", metrics: [metric], brandName: "客戶甲" });

    await userEvent.selectOptions(screen.getByLabelText("類型"), "CASE");
    await confirm("確認轉換");
    expect(screen.getByLabelText("產業")).toHaveValue("i1");
    expect(screen.getByLabelText("品牌名稱")).toHaveValue("客戶甲");
  });

  it("發布內容含未公開品牌名稱時指出位置，確認後仍可發布", async () => {
    show({ excerpt: "與客戶甲合作", status: "PUBLISHED" });

    await save();
    expect(screen.getByRole("dialog")).toHaveTextContent("摘要");
    expect(fetchMock).not.toHaveBeenCalled();
    await confirm("仍要發布");

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  });

  it("草稿儲存不提醒", async () => {
    show({ excerpt: "與客戶甲合作" });

    await save();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("取消品牌名稱提醒後不儲存", async () => {
    show({ excerpt: "與客戶甲合作", status: "PUBLISHED" });

    await save();
    await confirm("取消");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("提醒範圍包含公開指標文字與封面替代文字", async () => {
    show({ status: "PUBLISHED", coverImageAlt: "客戶甲門市", metrics: [{ ...metric, name: "客戶甲觸及", public: true, period: "p", basis: "b" }] });

    await save();

    expect(screen.getByRole("dialog")).toHaveTextContent("封面替代文字、公開指標");
  });

  it.each([
    ["產業", () => userEvent.selectOptions(screen.getByLabelText("產業"), "i2"), { industryId: "i2" }],
    ["指標", () => userEvent.type(screen.getByLabelText("數值"), "1"), { metrics: [{ ...metric, value: "+8041" }] }],
  ])("自動儲存等待中只改%s，送出的是最新值", async (_name, change, expected) => {
    show();
    // 先讓表單成為已修改狀態，之後的變更只靠相依欄位重新排程
    await userEvent.type(screen.getByLabelText("摘要"), "改");

    await change();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled(), { timeout: 3000 });
    expect(sent()).toMatchObject(expected);
  });

  it("發布時公開指標不完整，焦點移到第二筆缺少的統計期間", async () => {
    show({ status: "PUBLISHED", metrics: [
      { ...metric, public: true, period: "上半年", basis: "平台" },
      { ...metric, public: true, basis: "平台" },
    ] });
    await save();
    expect(screen.getAllByLabelText("統計期間")[1]).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("伺服器指出產業問題時，焦點移到產業欄位並說明", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400, json: async () => (
      { success: false, message: "請先選擇產業，才能儲存已發布的案例", code: "CASE_INDUSTRY_REQUIRED" }
    ) });
    show({ status: "PUBLISHED", industryId: "i1", brandName: null });

    await save();

    await waitFor(() => expect(screen.getByLabelText("產業")).toHaveFocus());
    expect(screen.getByLabelText("產業")).toHaveAccessibleDescription(expect.stringContaining("請先選擇產業"));
    expect(screen.getByLabelText("產業")).toHaveAttribute("aria-invalid", "true");
  });

  it("還原版本前說明哪些項目會改為不公開", async () => {
    fetchMock.mockImplementation(async (url: string) => ({ ok: true, json: async () => ({ success: true, data: url.endsWith("/versions")
      ? [{ id: "v1", title: "舊版", editorName: "甲", createdAt: "2026-01-01T00:00:00Z" }]
      : { id: "v1", title: "舊版", excerpt: "", content: "", snapshot: {
        brandName: "客戶甲", brandPublic: true, metrics: [{ ...metric, public: true }],
      } } }) }));
    show();

    await userEvent.click(screen.getByRole("button", { name: "變更紀錄" }));
    await userEvent.click(await screen.findByRole("button", { name: "還原" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("改為不公開：品牌名稱、指標「觸及」");
    expect(dialog).toHaveTextContent("重新勾選並確認授權");
  });

  it("還原確認框說明舊版文字仍會公開，還原後顯示提醒", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => ({ ok: true, json: async () => ({ success: true, data:
      init?.method === "POST" ? { skippedCategories: [], skippedTags: [], warnings: ["內容含未公開的品牌名稱（摘要）"] }
      : url.endsWith("/versions") ? [{ id: "v1", title: "舊版", editorName: "甲", createdAt: "2026-01-01T00:00:00Z" }]
      : { id: "v1", title: "舊版", excerpt: "", content: "", snapshot: {} } }) }));
    show();

    await userEvent.click(screen.getByRole("button", { name: "變更紀錄" }));
    await userEvent.click(await screen.findByRole("button", { name: "還原" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("舊版標題、摘要與內文若含客戶名稱，仍會公開");
    await confirm("確認還原");

    expect(await screen.findByRole("dialog", { name: "已還原版本" })).toHaveTextContent("內容含未公開的品牌名稱（摘要）");
  });

  it("類型轉換的新網址使用目前輸入的代稱", async () => {
    show();
    await userEvent.clear(screen.getByLabelText("Slug（網址）"));
    await userEvent.type(screen.getByLabelText("Slug（網址）"), "renamed");

    await userEvent.selectOptions(screen.getByLabelText("類型"), "ARTICLE");

    expect(screen.getByRole("dialog")).toHaveTextContent("由 /cases/demo 改為 /blog/renamed");
  });

  it("有無法讀取的指標時提示，儲存不覆寫；確認捨棄後才送出", async () => {
    show({ unreadableMetrics: 2 });
    expect(screen.getByRole("alert")).toHaveTextContent("2 筆指標資料格式不符");

    await save();
    expect(sent()).not.toHaveProperty("metrics");

    await userEvent.click(screen.getByRole("button", { name: "捨棄無法讀取的項目" }));
    await confirm("確認捨棄");
    await save();
    expect(sent().metrics).toEqual([metric]);
  });

  it("顯示排程沒有發布的原因", () => {
    render(<AdminPostForm mode="edit" postId="p1" initial={caseInitial} categories={[]} tags={[]} industries={industries}
      publishBlockedReason="案例需要選擇產業才能發布" />);

    expect(screen.getByText(/排程未發布：案例需要選擇產業/)).toBeVisible();
  });
});
