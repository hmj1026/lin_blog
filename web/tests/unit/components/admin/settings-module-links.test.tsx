import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SettingsModuleLinks } from "@/components/admin/settings-module-links";

const hrefs = () => screen.getAllByRole("link").map((link) => link.getAttribute("href"));

describe("站點設定的模組入口", () => {
  it("管理者看到各模組入口與固定的隱私權路徑", () => {
    render(<SettingsModuleLinks permissions={["settings:manage", "subscribers:view", "posts:write"]} />);

    expect(hrefs()).toEqual([
      "/admin/appearance", "/admin/about", "/admin/inquiries/settings", "/admin/subscribers", "/admin/cases", "/privacy",
    ]);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("外觀與首頁的說明包含案例頁開關", () => {
    render(<SettingsModuleLinks permissions={["settings:manage"]} />);

    expect(screen.getByRole("link", { name: "外觀與首頁" }).closest("li")).toHaveTextContent("案例頁開關");
  });

  it("沒有權限的入口不顯示", () => {
    render(<SettingsModuleLinks permissions={["settings:manage"]} />);

    expect(hrefs()).not.toContain("/admin/subscribers");
    expect(hrefs()).not.toContain("/admin/cases");
  });
});
