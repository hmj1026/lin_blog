import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("案例編輯欄位", () => {
  beforeAll(preloadEditor);
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: {} }) });
  });

  it("文章不顯示產業與成果指標", () => {
    show({ type: "ARTICLE" });

    expect(screen.queryByLabelText("產業")).toBeNull();
    expect(screen.queryByRole("group", { name: "成果指標" })).toBeNull();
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

  it("顯示排程沒有發布的原因", () => {
    render(<AdminPostForm mode="edit" postId="p1" initial={caseInitial} categories={[]} tags={[]} industries={industries}
      publishBlockedReason="案例需要選擇產業才能發布" />);

    expect(screen.getByText(/排程未發布：案例需要選擇產業/)).toBeVisible();
  });
});
