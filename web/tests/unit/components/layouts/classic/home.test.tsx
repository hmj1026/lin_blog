import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ClassicHome } from "@/components/layouts/classic/home";

const getSettings = vi.hoisted(() => vi.fn());

vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listPublishedPosts: vi.fn(async () => []), listActiveCategories: vi.fn(async () => []) },
  siteSettingsQueries: { getOrCreateDefault: getSettings },
}));
vi.mock("@/components/newsletter-acquisition", () => ({ NewsletterAcquisition: () => null }));
vi.mock("@/components/content-image", () => ({
  ContentImage: ({ src, alt }: { src: string; alt: string }) => <span role="img" aria-label={alt} data-src={src} />,
}));

const KEYS = [
  "heroBadge", "heroTitle", "heroSubtitle", "heroImage",
  "featuredTitle", "featuredDesc", "categoriesTitle", "categoriesDesc", "latestTitle", "latestDesc",
];
const withAll = (value: string | null) => Object.fromEntries(KEYS.map((key) => [key, value]));
const hero = () => screen.getByRole("img", { name: "Community hero" });

describe("經典版首頁文案", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([["從未設定", null], ["清空過", ""]])("%s的欄位顯示預設文字與預設圖片", async (_name, value) => {
    getSettings.mockResolvedValue(withAll(value));

    render(await ClassicHome());

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("打造以「社群參與」為核心的內容體驗");
    for (const text of [
      "Client-First Blog · 社群驅動", "熱門精選：近期最受討論的文章", "三大主題，讓內容與社群形成循環", "最新文章",
      "每篇都附上可落地的步驟、檢查清單與案例，直接帶回你的團隊。",
    ]) expect(screen.getByText(text)).toBeInTheDocument();
    expect(hero()).toHaveAttribute("data-src", "/images/hero-community.svg");
  });

  it("有內容時照原樣顯示", async () => {
    getSettings.mockResolvedValue({ ...withAll("自訂"), heroTitle: "自訂主標", heroImage: "/api/files/a" });

    render(await ClassicHome());

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("自訂主標");
    expect(hero()).toHaveAttribute("data-src", "/api/files/a");
  });
});
