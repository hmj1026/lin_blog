import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import LoginPage from "@/app/login/page";
import GlobalError from "@/app/global-error";
import Confirm from "@/app/(frontend)/newsletter/confirm/page";
import Manage from "@/app/(frontend)/newsletter/manage/page";
import FrontendLayout from "@/app/(frontend)/layout";
import AdminLayout from "@/app/(admin)/layout";
import { NewsletterForm } from "@/components/newsletter-form";
import { UserAdminClient } from "@/components/admin/user-admin-client";
import { NavbarClient } from "@/components/layouts/classic/navbar-client";
import { Toc } from "@/components/toc";

vi.mock("@/env.public", () => ({ publicEnv: { NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "test-site-key" } }));
vi.mock("@/hooks/use-admin-entry", () => ({ useAdminEntry: () => null }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({}),
  usePathname: () => "/",
}));
vi.mock("next-auth/react", () => ({ signIn: vi.fn() }));
vi.mock("@/components/logo", () => ({ Logo: () => null }));
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/lib/server-queries", () => ({
  newsletterQueries: { getManagementState: async () => "available" },
  siteSettingsQueries: { getDefault: async () => null },
}));
vi.mock("@/lib/auth", () => ({ getSession: async () => ({ user: { email: "a@example.com", roleId: "1" } }) }));
vi.mock("@/lib/rbac", () => ({ sessionHasPermission: (_: unknown, key: string) => key === "admin:access" }));
vi.mock("@/lib/admin-navigation", () => ({ buildAdminNavigation: () => [] }));
vi.mock("@/lib/server/active-layout", () => ({ getActiveLayout: async () => ({ layout: "CLASSIC" }) }));
vi.mock("@/components/admin/sidebar", () => ({ AdminSidebar: () => <button>側欄</button> }));
vi.mock("@/components/layouts/classic/navbar", () => ({ Navbar: () => <button>導覽</button> }));
vi.mock("@/components/layouts/classic/footer", () => ({ Footer: () => null }));
vi.mock("@/components/layouts/editorial/header", () => ({ EditorialHeader: () => null }));
vi.mock("@/components/layouts/editorial/footer", () => ({ EditorialFooter: () => null }));

// 先卸載再移除模擬物件：目錄可能還有未執行的 effect，會用到 IntersectionObserver。
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("登入使用帳號與目前密碼的自動填入提示", () => {
  const { container } = render(<LoginPage />);
  expect(container.querySelector('[name="email"]')).toHaveAttribute("autocomplete", "username");
  expect(container.querySelector('[name="password"]')).toHaveAttribute("autocomplete", "current-password");
});

it("電子報訂閱允許填入信箱", () => {
  const { container } = render(<NewsletterForm placement="HOME" siteName="晴天" />);
  expect(container.querySelector('[type="email"]')).toHaveAttribute("autocomplete", "email");
});

it("新增與編輯他人帳號都停用個資填入並提示建立新密碼", () => {
  const role = { id: "1", key: "ADMIN", name: "管理員" };
  render(<UserAdminClient roles={[role]} initialUsers={[{
    id: "2", email: "a@example.com", name: "甲", roleId: role.id,
    roleKey: role.key, roleName: role.name, deletedAt: null,
  }]} />);
  fireEvent.click(screen.getByRole("button", { name: /^編輯使用者/ }));
  for (const label of ["新使用者 Email", "新使用者名稱", "使用者 Email", "使用者名稱"]) {
    expect(screen.getByLabelText(label)).toHaveAttribute("autocomplete", "off");
  }
  for (const label of ["初始密碼", "新密碼"]) {
    expect(screen.getByLabelText(label)).toHaveAttribute("autocomplete", "new-password");
  }
});

it("全域錯誤文件標示正體中文", () => {
  const html = renderToStaticMarkup(<GlobalError error={new Error()} reset={vi.fn()} />);
  expect(html).toContain('<html lang="zh-Hant">');
});

it("電子報確認與管理頁沿用版面的主要內容區", async () => {
  for (const page of [<Confirm key="confirm" />, await Manage()]) {
    const { container } = render(page);
    expect(container.firstElementChild?.tagName).toBe("DIV");
    expect(container.querySelector("main")).toBeNull();
  }
});

it("經典導覽列有名稱", () => {
  render(<NavbarClient navItems={[]} />);
  expect(screen.getByRole("navigation", { name: "主要導覽" })).toBeInTheDocument();
});

it.each([["前台", FrontendLayout], ["後台", AdminLayout]] as const)("%s 首次按 Tab 可跳到主要內容", async (_, Layout) => {
  render(await Layout({ children: "內容" }));
  await userEvent.tab();
  const link = screen.getByRole("link", { name: "跳到主要內容" });
  expect(link).toHaveFocus();
  expect(link).toHaveAttribute("href", "#main-content");
  expect(link).toHaveClass("sr-only", "focus:not-sr-only");
  const main = screen.getByRole("main");
  expect(main).toHaveAttribute("id", "main-content");
  expect(main).toHaveAttribute("tabindex", "-1");
});

it("減少動態時全站關閉動畫、轉場與平滑捲動", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const rule = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]+/)?.[0];
  for (const declaration of ["animation: none", "transition: none", "scroll-behavior: auto"]) {
    expect(rule).toContain(declaration);
  }
});

it.each([[true, "auto"], [false, "smooth"]] as const)("目錄點擊依減少動態偏好（%s）捲動", async (reduce, behavior) => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query === "(prefers-reduced-motion: reduce)" }));
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  render(<><article><h2>甲</h2><h2>乙</h2></article><Toc /></>);
  const heading = screen.getByRole("heading", { name: "甲" });
  heading.scrollIntoView = vi.fn();
  fireEvent.click(await screen.findByRole("link", { name: "甲" }));
  expect(heading.scrollIntoView).toHaveBeenCalledWith({ behavior, block: "start" });
});
