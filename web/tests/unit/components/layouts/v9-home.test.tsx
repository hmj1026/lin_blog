import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { V9Home } from "@/components/layouts/v9/home";
import type { V9Block } from "@/lib/server/storefront-v9";

vi.mock("server-only", () => ({}));

const focus = { x: 80, y: 20 };
const image = (name: string) => ({ image: `/api/files/${name}`, alt: `${name} 的照片`, focus });
const copy = (title: string) => ({ eyebrow: "", title, description: "", links: [] });
const card = (title: string, cover: string | null = null) => ({
  href: `/blog/${title}`, title, category: "策略", image: cover, excerpt: `${title} 摘要`, date: "2026-01-02",
});

const hero = (picture: ReturnType<typeof image> | null): V9Block => ({ key: "hero", ...copy("第一行\n第二行"), image: picture });
const life = (picture: ReturnType<typeof image> | null): V9Block => ({ key: "life", ...copy("生活"), image: picture, posts: [card("散步")] });
const show = (...blocks: V9Block[]) => render(<V9Home siteName="行銷靈感誌" blocks={blocks} />).container;

describe("V9 首頁", () => {
  it("依傳入的順序顯示區塊，只有一個主標題", () => {
    const container = show(life(null), hero(null));
    expect([...container.querySelectorAll("[data-home-section]")].map((node) => node.getAttribute("data-home-section"))).toEqual(["life", "hero"]);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("沒有主視覺標題時以站名作為主標題", () => {
    show(life(null));
    expect(screen.getByRole("heading", { level: 1, name: "行銷靈感誌" })).toBeInTheDocument();
  });

  it("圖片依焦點裁切並標記位置；第一張優先載入，其餘延後", async () => {
    const container = show(hero(image("hero")), life(image("life")));
    const slot = container.querySelector<HTMLElement>('[data-placement="life"]')!;
    expect(slot.style.getPropertyValue("--v9-focus")).toBe("80% 20%");
    expect(await screen.findByAltText("hero 的照片")).toHaveAttribute("fetchpriority", "high");
    expect(screen.getByAltText("life 的照片")).toHaveAttribute("loading", "lazy");
  });

  it("第一個區塊是服務或案例時，它的第一張圖優先載入", async () => {
    const service = (id: string, picture: ReturnType<typeof image> | null) => ({ id, name: id, summary: "", href: `/services#${id}`, image: picture });
    const services: V9Block = { key: "services", ...copy("服務"), items: [service("a", null), service("b", image("b")), service("c", image("c"))] };
    const cases: V9Block = { key: "cases", ...copy("案例"), item: { href: "/cases/x", title: "案例", excerpt: "", image: "/api/files/x", imageAlt: "圖表", info: null } };
    const { unmount } = render(<V9Home siteName="站" blocks={[services, cases]} />);
    expect(await screen.findByAltText("b 的照片")).toHaveAttribute("fetchpriority", "high");
    expect(screen.getByAltText("c 的照片")).toHaveAttribute("loading", "lazy");
    expect(screen.getByAltText("圖表")).toHaveAttribute("loading", "lazy");
    unmount();
    show(cases, services);
    expect(screen.getByAltText("圖表")).toHaveAttribute("fetchpriority", "high");
  });

  it("只有圖片的主視覺不留文字區，避免手機多出空白", () => {
    const container = show({ key: "hero", ...copy(""), image: image("hero") });
    expect(container.querySelector(".v9-hero .v9-slot")).toBeInTheDocument();
    expect(container.querySelector(".v9-hero .v9-copy")).toBeNull();
  });

  it("沒有圖片時改用文字版面，不留圖框", () => {
    const container = show(
      hero(null), life(null), { key: "about", ...copy("關於"), image: null },
      { key: "services", ...copy("服務"), items: [
        { id: "a", name: "有圖", summary: "說明", href: "/services#service-a", image: image("a") },
        { id: "b", name: "無圖", summary: "說明", href: "/services#service-b", image: null },
      ] },
    );
    expect(container.querySelectorAll(".v9-slot")).toHaveLength(1);
    expect(container.querySelector('[data-placement="service:a"]')).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /無圖/ })).toHaveAttribute("href", "/services#service-b");
  });

  it("第一篇精選用大圖，沒有封面的文章以標題色塊代替", () => {
    show({ key: "content", ...copy("文章"), lead: [card("甲", "/api/files/a"), card("乙")], latest: [card("丙")] });
    const region = screen.getByRole("region", { name: "文章" });
    expect(within(region).getAllByRole("heading", { level: 3 }).map((node) => node.textContent)).toEqual(["甲", "乙", "丙"]);
    expect(region.querySelectorAll("img")).toHaveLength(1);
    expect(region.querySelectorAll("[data-cover-text][aria-hidden=true]")).toHaveLength(1);
  });

  it("工具箱區塊以卡片列出工具，卡片標題低一層", () => {
    const tool = {
      id: "t1", slug: "budget", publishedAt: null, kind: "DOWNLOAD", calculatorKey: null, preview: { lines: ["模板"] },
      content: { name: "行銷模板", summary: "整理方向" },
    };
    show({ key: "tools", ...copy("直接拿去用"), links: [{ label: "全部工具", href: "/tools" }], items: [tool as never] });
    const region = screen.getByRole("region", { name: "直接拿去用" });
    expect(within(region).getByRole("heading", { level: 3, name: "行銷模板" })).toBeInTheDocument();
    expect(within(region).getByRole("link", { name: /行銷模板/ })).toHaveAttribute("href", "/tools/budget");
    expect(within(region).getByRole("link", { name: /全部工具/ })).toHaveAttribute("href", "/tools");
  });

  it("案例顯示產業、匿名標示與公開指標；沒有圖片時只有文字", () => {
    const item = {
      href: "/cases/x", title: "案例標題", excerpt: "案例摘要", imageAlt: "",
      info: { industry: { name: "醫療", slug: "m" }, brandName: null, cover: null, metrics: [{ name: "曝光", value: "18.7 萬", period: "一季", basis: "" }] },
    };
    const { unmount } = render(<V9Home siteName="站" blocks={[{ key: "cases", ...copy("案例"), item: { ...item, image: null } }]} />);
    const link = screen.getByRole("link", { name: /案例標題/ });
    expect(link).toHaveTextContent("醫療");
    expect(link).toHaveTextContent("客戶名稱已匿名");
    expect(link).toHaveTextContent("18.7 萬");
    expect(link.querySelector("img")).toBeNull();
    unmount();
    show({ key: "cases", ...copy("案例"), item: { ...item, image: "/api/files/c", imageAlt: "圖表" } });
    expect(screen.getByAltText("圖表")).toBeInTheDocument();
  });
});
