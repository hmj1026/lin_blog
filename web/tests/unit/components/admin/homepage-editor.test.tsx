import { afterEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HomepageEditor } from "@/components/admin/homepage/homepage-editor";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

afterEach(() => vi.unstubAllGlobals());

const posts = ["甲", "乙", "丙", "丁"].map(title => ({ id: title, title }));
/** 以生活分類和未公開文章模擬既有選取項目。 */
function setup(initial = structuredClone(DEFAULT_HOMEPAGE)) {
  render(<HomepageEditor initial={initial} categories={[{ id: "life", name: "旅遊", purpose: "LIFE", active: true },
    { id: "old", name: "舊分類", purpose: "PROFESSIONAL", active: false }]}
    posts={[{ id: "draft", title: "草稿標題", readable: false }]} />);
  return userEvent.setup();
}

it("鍵盤排序保留焦點，儲存開關、清空的標題與略過空列的連結", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ success: false, message: "無法寫入" }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ success: true, data: DEFAULT_HOMEPAGE }));
  vi.stubGlobal("fetch", send);
  const user = setup();
  screen.getByLabelText("上移編輯精選").focus();
  await user.keyboard("{Enter}");
  expect(screen.getByLabelText("下移編輯精選")).toHaveFocus();
  expect(screen.getByText(/編輯精選.*第 1/)).toBeInTheDocument();
  await user.click(screen.getByLabelText("顯示編輯精選"));
  await user.clear(screen.getByLabelText("編輯精選標題"));
  await user.clear(screen.getByDisplayValue("所有文章"));
  await user.click(screen.getByText("儲存首頁設定"));
  expect(await screen.findByText("無法寫入")).toBeVisible();
  expect(screen.getByLabelText("編輯精選標題")).toHaveValue("");
  const payload = JSON.parse(send.mock.calls[0][1].body);
  expect(payload.sections[0]).toMatchObject({ key: "featured", enabled: false, title: "" });
  expect(payload.sections[3].links).toEqual([]);
  expect(payload.navItems).toEqual(DEFAULT_HOMEPAGE.navItems);
  await user.click(screen.getByText("儲存首頁設定"));
  expect(await screen.findByText("已儲存首頁設定")).toBeVisible();
});

it("保留並可移除失效分類與文章，精選上限三篇", async () => {
  const initial = structuredClone(DEFAULT_HOMEPAGE);
  const fetchPosts = vi.fn().mockResolvedValue(Response.json({ success: true, data: { items: posts, totalPages: 1 } }));
  vi.stubGlobal("fetch", fetchPosts);
  initial.sections[1].postIds = ["失效"];
  initial.sections[2].categoryIds = ["life"];
  const user = setup(initial);
  expect(screen.getByLabelText("移除旅遊")).toBeVisible();
  expect(screen.getByText("已不存在的文章")).toBeVisible();
  expect(screen.getAllByText("目前不會顯示")).toHaveLength(2);
  for (const button of screen.getAllByRole("button", { name: /^移除/ })) fireEvent.click(button);
  expect(screen.queryByText("目前不會顯示")).toBeNull();
  await user.type(screen.getByLabelText("文章關鍵字"), "測試");
  await user.click(screen.getByText("搜尋文章"));
  for (const title of ["甲", "乙", "丙"]) await user.click(await screen.findByLabelText("加入" + title));
  expect(fetchPosts).toHaveBeenCalledWith("/api/site-appearance/featured-posts?query=%E6%B8%AC%E8%A9%A6&page=1");
  expect(screen.getByText("大圖")).toBeVisible();
  expect(screen.getByLabelText("加入丁")).toBeDisabled();
  await user.click(screen.getByLabelText("下移甲"));
  expect(screen.getByLabelText("下移甲")).toHaveFocus();
});

it("導覽名稱空白會阻擋送出", async () => {
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  const user = setup();
  await user.clear(screen.getByDisplayValue("文章總覽"));
  await user.click(screen.getByText("儲存首頁設定"));
  expect(screen.getByText("導覽名稱必填")).toBeVisible();
  expect(send).not.toHaveBeenCalled();
});

it("儲存後用按鈕調整導覽順序，移除過期的成功提示", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ success: true, data: DEFAULT_HOMEPAGE })));
  const user = setup();
  await user.click(screen.getByText("儲存首頁設定"));
  expect(await screen.findByText("已儲存首頁設定")).toBeVisible();
  await user.click(screen.getByLabelText("上移關於我"));
  expect(screen.getByLabelText("下移關於我")).toHaveFocus();
  expect(screen.queryByText("已儲存首頁設定")).toBeNull();
});

it("未公開文章與停用分類保留名稱，失效分類不可勾選", () => {
  const initial = structuredClone(DEFAULT_HOMEPAGE);
  initial.sections[1].postIds = ["draft"];
  initial.sections[3].categoryIds = ["old", "missing"];
  setup(initial);
  expect(screen.getByLabelText("移除草稿標題")).toBeVisible();
  expect(screen.getByLabelText("移除舊分類")).toBeVisible();
  expect(screen.getByText("已不存在的分類")).toBeVisible();
  expect(screen.getAllByText("目前不會顯示")).toHaveLength(3);
  expect(screen.queryByRole("checkbox", { name: "舊分類" })).toBeNull();
  expect(screen.getAllByRole("checkbox", { name: "旅遊" })).toHaveLength(1);
});

it("只在同列網址有內容時要求連結文字", async () => {
  const user = setup();
  const label = screen.getAllByLabelText("文字")[3];
  await user.clear(label);
  expect(label).toBeRequired();
  expect(label).toBeInvalid();
  await user.clear(screen.getByDisplayValue("/collaboration"));
  expect(label).not.toBeRequired();
});
