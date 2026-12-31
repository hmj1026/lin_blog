import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ServicesTemplate } from "@/components/templates/services-template";
import type { FeaturedCaseView } from "@/lib/server/storefront";
import { servicesPageSchema, toServicesView } from "@/modules/site-pages/client";

const service = (id: string, name: string) => ({ id, name, summary: "一句說明", items: ["甲", "乙"], enabled: true });
const page = toServicesView(servicesPageSchema.parse({
  title: "從策略出發", intro: "摘要",
  concerns: [{ text: "沒有整體方向", serviceId: "strategy" }],
  services: [service("ads", "廣告"), service("strategy", "策略")],
  steps: [{ title: "了解需求", description: "說明目標。" }],
}));
const featuredCase: FeaturedCaseView = { href: "/cases/demo", title: "案例標題", excerpt: "案例摘要", image: null, imageAlt: "", info: null };
const headings = () => screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);

describe("服務項目頁範本", () => {
  it("依序顯示困擾、服務、案例與合作流程", () => {
    render(<ServicesTemplate page={page} featuredCase={featuredCase} contactOpen />);
    expect(screen.getByRole("heading", { level: 1, name: "從策略出發" })).toBeVisible();
    expect(headings()).toEqual(["你現在卡在哪裡？", "服務項目", "精選案例", "合作流程"]);
    expect(screen.getByRole("link", { name: /案例標題/ })).toHaveAttribute("href", "/cases/demo");
  });

  it("精選案例可顯示外部 HTTPS 封面", () => {
    const image = "https://example.org/cover.jpg";
    render(<ServicesTemplate page={page} featuredCase={{ ...featuredCase, image, imageAlt: "案例封面" }} contactOpen />);
    expect(screen.getByRole("img", { name: "案例封面" })).toHaveAttribute("src", image);
  });

  it("困擾連到固定的服務位置，不受順序影響", () => {
    render(<ServicesTemplate page={page} featuredCase={null} contactOpen />);
    const link = screen.getByRole("link", { name: /沒有整體方向.*策略/ });
    const target = document.querySelector(link.getAttribute("href")!)!;
    expect(within(target as HTMLElement).getByRole("heading", { name: "策略" })).toBeVisible();
  });

  it("沒有案例與其他內容時，整個區塊都不輸出", () => {
    render(<ServicesTemplate page={{ ...page, concerns: [], steps: [] }} featuredCase={null} contactOpen />);
    expect(headings()).toEqual(["服務項目"]);
  });

  it("詢問連結帶著服務的識別碼；合作聯絡頁關閉時不顯示", () => {
    const { rerender } = render(<ServicesTemplate page={page} featuredCase={null} contactOpen />);
    expect(screen.getByRole("link", { name: "詢問這項服務：策略" })).toHaveAttribute("href", "/contact?service=strategy");
    rerender(<ServicesTemplate page={page} featuredCase={null} contactOpen={false} />);
    expect(screen.queryByRole("link", { name: /詢問這項服務/ })).toBeNull();
  });

  it("內容一律當成純文字顯示", () => {
    render(<ServicesTemplate page={{ ...page, intro: "<b>粗體</b>" }} featuredCase={null} contactOpen />);
    expect(screen.getByText("<b>粗體</b>")).toBeVisible();
  });
});
