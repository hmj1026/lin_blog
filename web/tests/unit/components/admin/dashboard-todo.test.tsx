import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { DashboardTodo } from "@/components/admin/dashboard-todo";

const POSTS = [
  { label: "篇草稿", count: 5, href: "/admin/posts?status=DRAFT" },
  { label: "篇排程", count: 0, href: "/admin/posts?status=SCHEDULED" },
];

it("未讀聯絡只列數量與不重複的邀約類型，並連到已篩選的清單", () => {
  render(<DashboardTodo unread={{ total: 3, latest: [{ typeName: "講課邀約" }, { typeName: "接案合作" }, { typeName: "講課邀約" }] }} health={null} posts={null} highRisk={null} />);
  const item = screen.getByRole("region", { name: "合作聯絡" });
  expect(item).toHaveTextContent("3 筆未讀，最新為：講課邀約、接案合作");
  expect(within(item).getByRole("link")).toHaveAttribute("href", "/admin/inquiries?status=UNREAD");
  expect(screen.queryByRole("region", { name: "首頁提醒" })).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "待發布內容" })).not.toBeInTheDocument();
});

it("待發布內容只列有內容的項目", () => {
  render(<DashboardTodo unread={null} health={null} posts={POSTS} highRisk={null} />);
  expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["5 篇草稿", "/admin/posts?status=DRAFT"]]);
});

it("沒有待處理的項目時分別說明", () => {
  render(<DashboardTodo unread={{ total: 0, latest: [] }} health={{ preparation: false, notices: [] }} posts={[]} highRisk={null} />);
  expect(screen.getByText("沒有未讀聯絡")).toBeVisible();
  expect(screen.getByText("沒有需要你處理的首頁項目")).toBeVisible();
  expect(screen.getByText("沒有草稿、排程或未發布的變更")).toBeVisible();
});

it("沒有任何權限時不顯示區塊", () => {
  const { container } = render(<DashboardTodo unread={null} health={null} posts={null} highRisk={null} />);
  expect(container).toBeEmptyDOMElement();
});

it("高風險操作說明期間並連到相同條件的活動紀錄", () => {
  const href = "/admin/audit?from=2026-12-25&to=2026-12-31&level=high";
  render(<DashboardTodo unread={null} health={null} posts={null} highRisk={{ count: 4, from: "2026-12-25", to: "2026-12-31", href }} />);
  const item = screen.getByRole("region", { name: "高風險操作" });
  expect(item).toHaveTextContent("近 7 天（台北時間 2026-12-25 至 2026-12-31）");
  expect(within(item).getByRole("link", { name: "4 筆高風險操作" })).toHaveAttribute("href", href);
});
