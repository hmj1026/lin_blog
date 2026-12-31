import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CategoryAdminClient } from "@/components/admin/category-admin-client";
import { InquiryTypeList } from "@/components/admin/inquiry-type-list";
import { NewsletterBackfillBatchClient } from "@/components/admin/newsletter-backfill-batch-client";
import { PostListClient } from "@/components/admin/post-list-client";
import { DraftToolbar } from "@/components/admin/draft-toolbar";
import { RoleAdminClient } from "@/components/admin/role-admin-client";
import { TagAdminClient } from "@/components/admin/tag-admin-client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const fetchMock = vi.fn();
const ok = (data: unknown = {}) => new Response(JSON.stringify({ success: true, data }));
const names = (elements: HTMLElement[]) => elements.map((element) => (element as HTMLInputElement).value);

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => ok());
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const role = (id: string, name: string) => ({ id, key: id.toUpperCase(), name, permissionKeys: [], activeUserCount: 0 });
const category = (id: string, name: string) => ({ id, slug: id, name, showInNav: false, navOrder: 0, postCount: 0, purpose: "PROFESSIONAL" as const, deletedAt: null });
const tag = (id: string, name: string) => ({ id, slug: id, name, postCount: 0, deletedAt: null });

describe("編輯名稱時清單順序不變", () => {
  it.each([
    ["角色", <RoleAdminClient key="r" permissions={[]} initialRoles={[role("a", "A"), role("b", "B")]} />, () => screen.getAllByRole("textbox", { name: "名稱" })],
    ["分類", <CategoryAdminClient key="c" initialCategories={[category("a", "A"), category("b", "B")]} />, () => screen.getAllByRole("textbox", { name: / 名稱$/ })],
    ["標籤", <TagAdminClient key="t" initialTags={[tag("a", "A"), tag("b", "B")]} />, () => screen.getAllByRole("textbox", { name: / 名稱$/ })],
  ])("%s", async (_name, element, inputs) => {
    render(element);
    const first = inputs()[0];
    await userEvent.clear(first);
    await userEvent.type(first, "Z");

    expect(names(inputs())).toEqual(["Z", "B"]);
  });
});

it("新增與複製角色時避開已刪除角色的代稱，復原後仍避開", async () => {
  render(<RoleAdminClient permissions={[]} initialRoles={[]} deletedRoles={[{ id: "d", key: "NEW_ROLE", name: "舊" }]} />);
  await userEvent.click(screen.getByRole("button", { name: "復原角色 舊" }));
  fetchMock.mockImplementation(async () => ok(role("n", "新角色")));
  await userEvent.click(screen.getByRole("button", { name: "新增角色" }));

  expect(JSON.parse(fetchMock.mock.calls[1][1].body as string).key).toBe("NEW_ROLE_2");
});

describe("分類確認視窗關閉後焦點回原按鈕", () => {
  it.each(["儲存", "刪除"])("%s", async (action) => {
    fetchMock.mockImplementation(async () => ok({ affectedPosts: 0, homepageReferences: [] }));
    render(<CategoryAdminClient initialCategories={[category("a", "A")]} />);
    await userEvent.type(screen.getByRole("textbox", { name: "A Slug" }), "x");
    const trigger = screen.getByRole("button", { name: action });
    // jsdom 不會讓停用中的按鈕失去焦點，這裡補上瀏覽器的行為
    fetchMock.mockImplementation(async () => {
      trigger.blur();
      return ok({ affectedPosts: 0, homepageReferences: [] });
    });

    await userEvent.click(trigger);
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "取消" }));

    expect(trigger).toHaveFocus();
  });
});

it("上移後焦點留在同一列的原按鈕", async () => {
  const items = ["甲", "乙"].map((name, index) => ({ id: `t${index}`, name, slug: `s${index}`, hint: null, enabled: true, deletedAt: null }));
  render(<InquiryTypeList items={items} />);
  const up = within(screen.getByRole("group", { name: "乙" })).getByRole("button", { name: "上移" });
  fetchMock.mockImplementation(async () => {
    up.blur();
    return ok();
  });

  await userEvent.click(up);

  await waitFor(() => expect(up).toHaveFocus());
});

it("排序後再儲存其他列，焦點不跳回排序按鈕", async () => {
  const items = ["甲", "乙"].map((name, index) => ({ id: `t${index}`, name, slug: `s${index}`, hint: null, enabled: true, deletedAt: null }));
  render(<InquiryTypeList items={items} />);
  const up = within(screen.getByRole("group", { name: "乙" })).getByRole("button", { name: "上移" });
  await userEvent.click(up);
  await waitFor(() => expect(up).toBeEnabled());

  const save = within(screen.getByRole("group", { name: "甲" })).getByRole("button", { name: "儲存" });
  fetchMock.mockImplementation(async () => {
    save.blur();
    return ok(items[0]);
  });
  await userEvent.click(save);
  await waitFor(() => expect(save).toBeEnabled());

  expect(up).not.toHaveFocus();
});

describe("取消補寄批次的確認區", () => {
  const counts = { QUEUED: 1, ACCEPTED: 0, UNKNOWN: 0, SENDING: 0, RETRYABLE: 0, FAILED: 0, CANCELLED: 0, EXPIRED: 0 };
  const batch = { id: "b", status: "ACTIVE", included: 1, skipped: 0, progressAt: "2026-09-05T00:00:00Z", updatedAt: "2026-09-05T00:00:00Z", pauseCode: null, counts };

  it.each([
    ["Esc", () => userEvent.keyboard("{Escape}")],
    ["返回", () => userEvent.click(screen.getByRole("button", { name: "返回" }))],
  ])("以%s關閉後焦點回「取消批次」", async (_name, close) => {
    fetchMock.mockImplementation(async () => ok([batch]));
    render(<NewsletterBackfillBatchClient canSend preview={null} />);
    const trigger = await screen.findByRole("button", { name: "取消批次" });
    await userEvent.click(trigger);

    await close();

    expect(screen.queryByRole("button", { name: "返回" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});

it("公開內容已更新的確認視窗取消後，焦點回「發布」", async () => {
  const draft = { hydrated: true, hasDraft: true, dirty: false, busy: null, conflict: null, unavailable: null, overwrite: null, skipped: [], unsaved: { dialog: null },
    publish: vi.fn(), dismissOverwrite: vi.fn() };
  const { rerender } = render(<DraftToolbar draft={draft as never} canPublish />);
  const publish = screen.getByRole("button", { name: "發布" });
  await userEvent.click(publish);
  // 瀏覽器會在按鈕停用時移除焦點
  publish.blur();
  rerender(<DraftToolbar draft={{ ...draft, overwrite: { message: "已更新", publicRevision: 2 } } as never} canPublish />);

  rerender(<DraftToolbar draft={draft as never} canPublish />);

  expect(publish).toHaveFocus();
});

const post = { id: "1", slug: "one", title: "One", type: "ARTICLE" as const, status: "PUBLISHED", featured: false, updatedAt: "2026-01-01T00:00:00Z", publishedAt: null, categories: [], tags: [], deletedAt: null, allowRawHtml: false, showRawHtmlToc: false };
const filters = { type: "ARTICLE" as const, deleted: false, sort: "updated-desc" as const, page: 1, pageSize: 20 };

it("篩選條件清除後下拉選單回到預設", () => {
  const { rerender } = render(<PostListClient posts={[post]} filters={{ ...filters, status: "PUBLISHED" }} />);
  expect(screen.getByRole("combobox", { name: "狀態" })).toHaveValue("PUBLISHED");

  rerender(<PostListClient posts={[post]} filters={filters} />);

  expect(screen.getByRole("combobox", { name: "狀態" })).toHaveValue("");
});

it("檢視開新分頁並在名稱中說明；星號在手機上有 44px", () => {
  render(<PostListClient posts={[post]} />);
  const view = screen.getByRole("link", { name: "檢視 /blog/one（開新分頁）" });

  expect(view).toHaveAttribute("target", "_blank");
  expect(view).toHaveAttribute("rel", "noopener noreferrer");
  expect(screen.getByRole("button", { name: "設為精選「One」" })).toHaveClass("min-h-11", "min-w-11", "md:min-h-0");
});
