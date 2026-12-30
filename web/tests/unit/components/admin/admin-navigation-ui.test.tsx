import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminSidebar } from "@/components/admin/sidebar";
import { TaxonomyTabs } from "@/components/admin/taxonomy-tabs";
import { StatusBadge } from "@/components/admin/status-badge";
import { buildAdminNavigation } from "@/lib/admin-navigation";

let pathname = "/admin";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const permissions = ["admin:access", "posts:write", "categories:manage", "tags:manage", "analytics:view"];

function renderSidebar() {
  render(
    <AdminSidebar
      navigationGroups={buildAdminNavigation({ permissions, showAbout: false })}
      account={{ email: "a@example.com", roleName: "編輯者" }}
      siteName="行銷靈感誌"
    />
  );
}

beforeEach(() => { pathname = "/admin"; });

describe("側欄", () => {
  it("顯示站名與內容管理系統", () => {
    renderSidebar();
    expect(screen.getByText("行銷靈感誌")).toBeInTheDocument();
    expect(screen.getByText("內容管理系統")).toBeInTheDocument();
  });

  it.each([
    ["/admin", "儀表板"],
    ["/admin/posts/new", "文章"],
    ["/admin/import-export", "文章"],
    ["/admin/analytics/posts/1", "流量分析"],
    ["/admin/tags", "分類與標籤"],
  ])("位於 %s 時只標示「%s」為目前項目", (path, label) => {
    pathname = path;
    renderSidebar();
    const current = screen.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
    expect(current.map((link) => link.textContent)).toEqual([label]);
  });
});

describe("分類與標籤頁籤", () => {
  it("標示目前頁面並可切換", () => {
    render(<TaxonomyTabs current="/admin/tags" permissions={permissions} />);
    expect(screen.getByRole("link", { name: "標籤" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "分類" })).toHaveAttribute("href", "/admin/categories");
  });

  it("只有一個頁面的權限時不顯示頁籤", () => {
    const { container } = render(<TaxonomyTabs current="/admin/tags" permissions={["tags:manage"]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

it("狀態標籤以文字說明狀態", () => {
  render(<StatusBadge tone="warning">未讀</StatusBadge>);
  expect(screen.getByText("未讀")).toBeVisible();
});
