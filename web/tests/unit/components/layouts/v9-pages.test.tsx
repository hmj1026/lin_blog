import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { PageHeader } from "@/components/layouts/v9/page-header";

const image = { image: "/api/files/photo", alt: "頁首照片", focus: { x: 80, y: 30 } };

it("頁首標示位置與焦點，清空圖片時只留下標題和說明", () => {
  const props = { title: "文章", description: "最新消息", placement: "blog-header" } as const;
  const { container, rerender } = render(<PageHeader {...props} image={image} />);
  expect(container.querySelector<HTMLElement>('[data-placement="blog-header"]')?.style.getPropertyValue("--v9-focus")).toBe("80% 30%");
  rerender(<PageHeader {...props} image={{ ...image, image: "" }} />);
  expect(container.querySelector(".v9-slot")).toBeNull();
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("文章");
  expect(screen.getByText("最新消息")).toBeVisible();
});

import { V9PostList } from "@/components/layouts/v9/templates/post-list";

const pagination = { page: 1, total: 0, totalPages: 0 };
const empty = { slug: "empty", name: "空分類", id: "1" };
const listed = { slug: "news", name: "消息", id: "2" };

it("文章總覽不列網址選中的空分類，保留搜尋及清除篩選", () => {
  render(<V9PostList kind="blog" posts={[]} pagination={pagination} categoryCount={1} chips={[listed, empty]}
    activeCategory={empty} unknownCategory={false} tags={[]} activeTag={undefined} paginationQueryParams={{}} />);
  expect(screen.queryByRole("link", { name: empty.name })).toBeNull();
  expect(screen.getByRole("link", { name: listed.name })).toHaveAttribute("href", "/blog?category=news");
  expect(screen.getByRole("searchbox")).toHaveAttribute("name", "q");
  expect(screen.getByRole("link", { name: "清除篩選" })).toHaveAttribute("href", "/blog");
});

it("生活空分類仍有標題，但不列入篩選", () => {
  render(<V9PostList kind="life" title="生活" category={empty} categories={[listed, empty]} posts={[]} pagination={pagination} />);
  expect(screen.getByRole("heading")).toHaveTextContent(empty.name);
  expect(screen.queryByRole("link", { name: empty.name })).toBeNull();
  expect(screen.getByRole("link", { name: listed.name })).toHaveAttribute("href", "/life/news");
});

it("搜尋超出頁碼可回到同一關鍵字的第一頁", () => {
  render(<V9PostList kind="search" query="A&B" result={{ kind: "results", query: "A&B", page: 2, pageSize: 10, total: 1, items: [] }} />);
  expect(screen.getByRole("link", { name: "回到第一頁" })).toHaveAttribute("href", "/search?q=A%26B&page=1");
});

import { V9CaseList } from "@/components/layouts/v9/templates/case-list";

it("有兩種公開產業才顯示篩選，換頁保留選取產業", () => {
  const props = { cases: [], activeSlug: listed.slug, pagination: { page: 1, total: 11, totalPages: 2 } };
  const { rerender } = render(<V9CaseList {...props} industries={[listed]} />);
  expect(screen.queryByRole("navigation", { name: "依產業篩選" })).toBeNull();
  rerender(<V9CaseList {...props} industries={[listed, empty]} />);
  expect(screen.getByRole("link", { name: listed.name })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "下一頁" })).toHaveAttribute("href", "/cases?industry=news&page=2");
});

import { V9Contact } from "@/components/layouts/v9/templates/contact";

it("聯絡表單關閉時仍保留聯絡方式和自訂標題", () => {
  render(<V9Contact title="邀請合作" description="來信聊聊" email="hello@example.com" settings={null}
    form={{ available: false, types: [], services: [] }} typeParam={null} serviceParam={null} headerImage={image} />);
  expect(screen.getByRole("heading")).toHaveTextContent("邀請合作");
  expect(screen.getByRole("link")).toHaveAttribute("href", "mailto:hello@example.com");
  expect(document.querySelector('[data-placement="contact-header"]')).toBeInTheDocument();
  expect(document.querySelector("form")).toBeNull();
});
