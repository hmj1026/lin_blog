import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NavbarClient } from "@/components/layouts/classic/navbar-client";
import { EditorialHeaderClient } from "@/components/layouts/editorial/header-client";
import { NotebookHeaderClient } from "@/components/layouts/notebook/header-client";

vi.mock("next/navigation", () => ({
  usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/theme-toggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/hooks/use-admin-entry", () => ({ useAdminEntry: () => null }));

const items = [{ href: "/blog", label: "文章" }];

/** hydration 前點擊沒有作用，按鈕以停用狀態表示尚不可用。 */
describe.each([
  ["經典", "切換選單", <NavbarClient key="c" navItems={items} />],
  ["編輯風", "選單", <EditorialHeaderClient key="e" showSearch siteName="站名" navItems={items} />],
  ["筆記風", "選單", <NotebookHeaderClient key="n" showSearch siteName="站名" navItems={items} />],
])("%s版型的手機選單按鈕", (_layout, name, header) => {
  it("伺服器輸出為停用，名稱不變", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(header);

    expect(container.querySelector(`button[aria-label="${name}"]`)).toBeDisabled();
  });

  it("掛載完成後可用", () => {
    render(header);

    expect(screen.getByRole("button", { name })).toBeEnabled();
  });
});
