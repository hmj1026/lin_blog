import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DashboardInquiries } from "@/components/admin/dashboard-inquiries";

const latest = [
  { id: "i1", typeName: "接案合作", createdAt: new Date("2026-12-25T01:30:00.000Z") },
  { id: "i2", typeName: "講課邀約", createdAt: new Date("2026-12-24T10:00:00.000Z") },
];
beforeEach(() => vi.stubEnv("TZ", "America/New_York"));
afterEach(() => vi.unstubAllEnvs());

it("未讀數連到已篩選的清單，每列只含類型與收件時間並可用鍵盤開啟詳情", async () => {
  const user = userEvent.setup();
  render(<DashboardInquiries total={7} latest={latest} />);

  expect(screen.getByRole("link", { name: "7 筆未讀聯絡" })).toHaveAttribute("href", "/admin/inquiries?status=UNREAD");
  const first = screen.getByRole("link", { name: "接案合作 2026-12-25 09:30" });
  expect(first).toHaveAttribute("href", "/admin/inquiries/i1");
  expect(screen.getByRole("link", { name: "講課邀約 2026-12-24 18:00" })).toHaveAttribute("href", "/admin/inquiries/i2");
  await user.tab();
  await user.tab();
  expect(first).toHaveFocus();
});

it("沒有未讀時說明", () => {
  render(<DashboardInquiries total={0} latest={[]} />);

  expect(screen.getByRole("link", { name: "0 筆未讀聯絡" })).toBeVisible();
  expect(screen.getByText("目前沒有未讀聯絡")).toBeVisible();
});
