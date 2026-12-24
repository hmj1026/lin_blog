import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CategoryAdminClient } from "@/components/admin/category-admin-client";
import { MediaLibraryClient } from "@/components/admin/media-library-client";
import { NewsletterBackfillBatchClient } from "@/components/admin/newsletter-backfill-batch-client";
import { NewsletterSettingsClient } from "@/components/admin/newsletter-settings-client";
import { RevisionHistory } from "@/components/admin/revision-history";
import { RoleAdminClient } from "@/components/admin/role-admin-client";
import { TagAdminClient } from "@/components/admin/tag-admin-client";
import { UserAdminClient } from "@/components/admin/user-admin-client";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const succeed = (data: unknown) => ({ ok: true, json: async () => ({ success: true, data }) });
const fail = (message: string) => ({ ok: false, json: async () => ({ success: false, message }) });

beforeEach(() => { fetchMock.mockReset(); });

describe("變更紀錄", () => {
  const revisions = [
    { id: 3, kind: "RESTORE", actor: null, createdAt: "2026-12-24T03:00:00Z" },
    { id: 2, kind: "UPDATE", actor: "小林", createdAt: "2026-12-24T02:00:00Z" },
    { id: 1, kind: "MERGE", actor: "小林", createdAt: "2026-12-24T01:00:00Z" },
  ];
  const detail = { ...revisions[1], changes: [{ label: "站點名稱", revision: "舊站名", current: "新站名" }] };
  const onReload = vi.fn();
  const renderHistory = (unsaved = false) =>
    render(<RevisionHistory resource="site-settings" name="站點設定" unsaved={unsaved} onReload={onReload} />);

  beforeEach(() => { onReload.mockReset(); });

  it("比較差異並確認後還原，完成後重新載入", async () => {
    fetchMock.mockResolvedValueOnce(succeed(revisions)).mockResolvedValueOnce(succeed(detail)).mockResolvedValueOnce(succeed({}));
    renderHistory(true);
    await click("站點設定 變更紀錄");
    const items = await screen.findAllByRole("listitem");
    expect(items[0]).toHaveTextContent("還原前");
    expect(items[1]).toHaveTextContent("小林");
    expect(within(items[2]).queryByRole("button")).not.toBeInTheDocument();
    await userEvent.click(within(items[1]).getByRole("button", { name: /檢視/ }));
    expect(await screen.findByText("舊站名")).toBeVisible();
    await click("還原成這個內容");
    expect(screen.getByRole("dialog", { name: "確認還原" })).toHaveTextContent("尚未儲存的輸入會遺失");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await click("確認還原");
    expect(await screen.findByRole("status")).toHaveTextContent("已還原");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/revisions/site-settings/default/2", expect.objectContaining({ method: "POST" }));
    expect(onReload).not.toHaveBeenCalled();
    await click("重新載入頁面");
    expect(onReload).toHaveBeenCalledOnce();
  });

  it("沒有紀錄時說明啟用前沒有保存，並標示保留筆數", async () => {
    fetchMock.mockResolvedValueOnce(succeed([]));
    renderHistory();
    await click("站點設定 變更紀錄");
    expect(await screen.findByText(/此功能啟用前的變更沒有保存/)).toBeVisible();
    expect(screen.getByText(/最近 50 筆.*永久移除/)).toBeVisible();
  });

  it("載入失敗可重試；還原失敗顯示原因且不重新載入", async () => {
    fetchMock.mockResolvedValueOnce(fail("載入失敗原因")).mockResolvedValueOnce(succeed(revisions))
      .mockResolvedValueOnce(succeed(detail)).mockResolvedValueOnce(fail("內容引用的媒體已被刪除"));
    renderHistory();
    await click("站點設定 變更紀錄");
    expect(await screen.findByRole("alert")).toHaveTextContent("載入失敗原因");
    await click("重試");
    await userEvent.click((await screen.findAllByRole("button", { name: /檢視/ }))[1]);
    await userEvent.click(await screen.findByRole("button", { name: "還原成這個內容" }));
    await click("確認還原");
    expect(await screen.findByRole("alert")).toHaveTextContent("媒體已被刪除");
    await click("關閉");
    expect(onReload).not.toHaveBeenCalled();
  });

  it("與目前內容相同時不提供還原", async () => {
    fetchMock.mockResolvedValueOnce(succeed([revisions[1]])).mockResolvedValueOnce(succeed({ ...detail, changes: [] }));
    renderHistory();
    await click("站點設定 變更紀錄");
    await userEvent.click(await screen.findByRole("button", { name: /檢視/ }));
    expect(await screen.findByText(/與目前內容相同/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "還原成這個內容" })).not.toBeInTheDocument();
  });
});

describe.each([
  ["分類", "categories", (merged: boolean) => <CategoryAdminClient initialCategories={[{ id: "a", slug: "a", name: "甲", postCount: 0, purpose: "PROFESSIONAL", showInNav: false, navOrder: 0, deletedAt: "2026-01-01", mergedInto: merged ? "乙" : undefined }]} />],
  ["標籤", "tags", (merged: boolean) => <TagAdminClient initialTags={[{ id: "a", slug: "a", name: "甲", postCount: 0, deletedAt: "2026-01-01", mergedInto: merged ? "乙" : undefined }]} />],
])("%s垃圾桶的合併撤銷", (label, path, element) => {
  it("確認後撤銷，並顯示搬回與略過的篇數", async () => {
    fetchMock.mockResolvedValueOnce(succeed({ movedPosts: 3, skippedPosts: 1 }));
    render(element(true));
    await click("垃圾桶");
    expect(screen.getByText("已合併至「乙」")).toBeVisible();
    await click("撤銷合併 甲");
    await click("確認撤銷");
    expect(await screen.findByRole("status")).toHaveTextContent(`搬回 3 篇文章；1 篇在合併後調整過，維持目前${label}`);
    expect(fetchMock).toHaveBeenCalledWith(`/api/${path}/a`, expect.objectContaining({ method: "PATCH", body: JSON.stringify({ undoMerge: true }) }));
    expect(screen.queryByRole("button", { name: "撤銷合併 甲" })).not.toBeInTheDocument();
  });

  it("目標已刪除時顯示原因並保留項目；一般刪除只提供復原", async () => {
    fetchMock.mockResolvedValueOnce(fail("請先復原目標或撤銷較晚的合併"));
    const { unmount } = render(element(true));
    await click("垃圾桶");
    await click("撤銷合併 甲");
    await click("確認撤銷");
    expect(await screen.findByRole("alert")).toHaveTextContent("請先復原目標");
    expect(screen.getByRole("button", { name: "撤銷合併 甲" })).toBeEnabled();
    unmount();
    render(element(false));
    await click("垃圾桶");
    expect(screen.queryByRole("button", { name: /撤銷合併/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "復原 甲" })).toBeEnabled();
  });
});

it("撤銷分類合併後保留伺服器復原的導覽設定，再次儲存不會改掉", async () => {
  fetchMock.mockResolvedValueOnce(succeed({ movedPosts: 0, skippedPosts: 0, showInNav: true })).mockResolvedValueOnce(succeed({}));
  render(<CategoryAdminClient initialCategories={[{ id: "a", slug: "a", name: "甲", postCount: 0, purpose: "PROFESSIONAL", showInNav: false, navOrder: 0, deletedAt: "2026-01-01", mergedInto: "乙" }]} />);
  await click("垃圾桶");
  await click("撤銷合併 甲");
  await click("確認撤銷");
  await screen.findByRole("status");
  await click("返回分類");
  expect(screen.getByRole("checkbox", { name: "甲 顯示於導覽" })).toBeChecked();
  expect(screen.queryByRole("button", { name: "取消編輯 甲" })).not.toBeInTheDocument();
  await click("儲存");
  expect(JSON.parse(fetchMock.mock.lastCall![1].body)).toMatchObject({ showInNav: true });
});

describe("已刪除項目的復原入口", () => {
  const upload = { id: "u", originalName: "圖.png", mimeType: "image/png", size: 1, createdAt: "2026-01-01", src: "/api/files/u" };
  const pagination = { page: 1, pageSize: 20, total: 1, totalPages: 1 };

  it("媒體可復原；原檔遺失時說明原因", async () => {
    fetchMock.mockResolvedValueOnce(fail("原始檔案已不存在")).mockResolvedValueOnce(succeed({ id: "u" }));
    render(<MediaLibraryClient initialUploads={[upload]} filters={{ search: "", type: "", deleted: true }} pagination={pagination} />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "刪除" })).not.toBeInTheDocument();
    await click("復原 圖.png");
    expect(await screen.findByRole("alert")).toHaveTextContent("原始檔案已不存在");
    await click("復原 圖.png");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("原網址可再次開啟"));
    expect(screen.queryByText("圖.png")).not.toBeInTheDocument();
  });

  it("停用的使用者另列清單，角色已刪除時說明先復原角色", async () => {
    const user = { id: "u", email: "a@example.com", name: null, roleId: "r", roleKey: "R", roleName: "寫手", deletedAt: "2026-01-01" };
    fetchMock.mockResolvedValueOnce(fail("使用者所屬的角色已刪除，請先復原角色")).mockResolvedValueOnce(succeed({ ...user, deletedAt: null }));
    render(<UserAdminClient initialUsers={[user]} roles={[]} />);
    expect(screen.queryByText("a@example.com")).not.toBeInTheDocument();
    await click("已停用帳號");
    await click("復原使用者 a@example.com");
    expect(await screen.findByRole("alert")).toHaveTextContent("請先復原角色");
    await click("復原使用者 a@example.com");
    expect(await screen.findByRole("status")).toHaveTextContent("已復原 a@example.com");
    await click("返回啟用中");
    expect(screen.getByText("a@example.com")).toBeInTheDocument();
  });

  it("角色可復原", async () => {
    fetchMock.mockResolvedValueOnce(succeed({ id: "r" }));
    render(<RoleAdminClient permissions={[]} initialRoles={[]} deletedRoles={[{ id: "r", key: "WRITER", name: "寫手" }]} />);
    await click("復原角色 寫手");
    expect(await screen.findByRole("status")).toHaveTextContent("已復原「寫手」");
    expect(fetchMock).toHaveBeenCalledWith("/api/roles/r", { method: "PATCH" });
    expect(screen.queryByRole("region", { name: "已刪除的角色" })).not.toBeInTheDocument();
  });
});

describe("不可逆提醒", () => {
  const settings = { showNewsletter: true, newsletterEmailEnabled: false, newsletterRetentionDays: 180, newsletterDailyLimit: 80, newsletterMonthlyLimit: 2400, newsletterBackfillDailyLimit: 60 };

  it("縮短保存期限須確認並顯示新舊天數；延長不需確認", async () => {
    fetchMock.mockImplementation(async (_url, init) => succeed({ ...settings, ...JSON.parse(init.body) }));
    render(<NewsletterSettingsClient initialSettings={settings} canConfigure />);
    const days = screen.getByRole("spinbutton", { name: "延後申請保存天數" });
    await userEvent.clear(days);
    await userEvent.type(days, "60");
    await click("儲存訂閱設定");
    expect(within(screen.getByRole("dialog")).getByRole("note")).toHaveTextContent("由 180 天縮短為 60 天");
    await click("取消");
    expect(fetchMock).not.toHaveBeenCalled();
    await click("儲存訂閱設定");
    await click("確認縮短");
    expect(await screen.findByRole("status")).toHaveTextContent("已儲存");
    await userEvent.clear(days);
    await userEvent.type(days, "90");
    await click("儲存訂閱設定");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("恢復補寄前說明已寄出的信件無法收回", async () => {
    const counts = { QUEUED: 1, SENDING: 0, RETRYABLE: 0, UNKNOWN: 0 };
    const batch = { id: "b", status: "PAUSED", counts, included: 1, skipped: 0, progressAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", pauseCode: null };
    fetchMock.mockResolvedValue(succeed([batch]));
    render(<NewsletterBackfillBatchClient canSend preview={null} />);
    await userEvent.click(await screen.findByRole("button", { name: "恢復批次" }));
    expect(within(screen.getByRole("dialog")).getByRole("note")).toHaveTextContent("已寄出的信件無法收回");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await click("確認恢復");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/admin/subscribers/backfill/batches", expect.objectContaining({ body: JSON.stringify({ action: "resume", id: "b" }) })));
  });
});
