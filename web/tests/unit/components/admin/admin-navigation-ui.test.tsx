import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminSectionTabs } from "@/components/admin/admin-section-tabs";
import { AdminSidebar } from "@/components/admin/sidebar";
import { StatusBadge } from "@/components/admin/status-badge";
import { buildAdminNavigation } from "@/lib/admin-navigation";

let pathname = "/admin";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const sections = buildAdminNavigation([
  "admin:access", "posts:write", "categories:manage", "tags:manage", "analytics:view", "uploads:write",
]);
/** 有標示目前位置的連結，以及標示的值。 */
const markedLinks = () =>
  screen.getAllByRole("link").filter((link) => link.hasAttribute("aria-current")).map((link) => [link.textContent, link.getAttribute("aria-current")]);

function renderSidebar() {
  render(<AdminSidebar sections={sections} account={{ email: "a@example.com", roleName: "編輯者" }} siteName="行銷靈感誌" />);
}

beforeEach(() => { pathname = "/admin"; });

describe("側欄", () => {
  it("顯示站名與內容管理系統", () => {
    renderSidebar();
    expect(screen.getByText("行銷靈感誌")).toBeInTheDocument();
    expect(screen.getByText("內容管理系統")).toBeInTheDocument();
  });

  it.each([
    ["/admin", "儀表板", "page"],
    ["/admin/posts", "內容管理", "page"],
    ["/admin/posts/new", "內容管理", "true"],
    ["/admin/import-export", "內容管理", "true"],
    ["/admin/analytics/posts/1", "儀表板", "true"],
    ["/admin/tags", "內容管理", "true"],
    ["/admin/media", "媒體庫", "page"],
  ])("位於 %s 時只標示「%s」，aria-current 為 %s", (path, label, value) => {
    pathname = path;
    renderSidebar();
    expect(markedLinks()).toEqual([[label, value]]);
  });
});

describe("頁籤", () => {
  it("以所屬選單命名，標示目前頁面並可切換", () => {
    pathname = "/admin/tags";
    render(<AdminSectionTabs sections={sections} />);
    const tabs = within(screen.getByRole("navigation", { name: "內容管理" }));
    expect(markedLinks()).toEqual([["標籤", "page"]]);
    expect(tabs.getByRole("link", { name: "分類" })).toHaveAttribute("href", "/admin/categories");
  });

  it.each([
    ["/admin/posts", "page"],
    ["/admin/posts/new", "true"],
  ])("位於 %s 時「文章」頁籤的 aria-current 為 %s", (path, value) => {
    pathname = path;
    render(<AdminSectionTabs sections={sections} />);
    expect(markedLinks()).toEqual([["文章", value]]);
  });

  it.each(["/admin/media", "/admin/unknown"])("%s 沒有可切換的頁面時不顯示頁籤", (path) => {
    pathname = path;
    const { container } = render(<AdminSectionTabs sections={sections} />);
    expect(container).toBeEmptyDOMElement();
  });
});

it("狀態標籤以文字說明狀態", () => {
  render(<StatusBadge tone="warning">未讀</StatusBadge>);
  expect(screen.getByText("未讀")).toBeVisible();
});
