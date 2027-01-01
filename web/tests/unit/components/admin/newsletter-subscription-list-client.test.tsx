import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NewsletterSubscriptionListClient } from "@/components/admin/newsletter-subscription-list-client";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock }) }));
Object.assign(navigator, { clipboard: { writeText: vi.fn() } });

const items = [
  {
    id: "s1",
    name: "Reader One",
    email: "reader1@example.com",
    status: "CONFIRMED" as const,
    consentNoticeVersion: "2026-09-05-v1",
    createdAt: "2026-01-02T03:04:05.000Z",
    requestedAt: "2026-01-02T03:04:05.000Z",
    confirmedAt: "2026-01-03T03:04:05.000Z",
    lastUnsubscribedAt: null,
  },
  {
    id: "s2",
    name: null,
    email: "reader2@example.com",
    status: "CONFIRMED" as const,
    consentNoticeVersion: "2026-09-05-v1",
    createdAt: "2026-01-03T03:04:05.000Z",
    requestedAt: "2026-01-03T03:04:05.000Z",
    confirmedAt: "2026-01-04T03:04:05.000Z",
    lastUnsubscribedAt: null,
  },
];

const commonProps = {
  items,
  filters: { search: "", status: "CONFIRMED" as const },
  pagination: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
  counts: { PENDING: 4, CONFIRMED: 7, UNSUBSCRIBED: 2 },
  growth: { last7Days: 3, last30Days: 9 },
};

describe("NewsletterSubscriptionListClient", () => {
  beforeEach(() => vi.clearAllMocks());

  it("訂閱關係表格放在可鍵盤捲動的具名區域", () => {
    render(<NewsletterSubscriptionListClient {...commonProps} />);
    const region = screen.getByRole("region", { name: "訂閱者名單資料表" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it("呈現 URL 驅動狀態篩選、搜尋、分頁與 confirmed growth", () => {
    render(
      <NewsletterSubscriptionListClient
        {...commonProps}
        filters={{ search: "reader", status: "CONFIRMED" }}
        pagination={{ page: 2, pageSize: 20, total: 40, totalPages: 2 }}
      />
    );

    expect(screen.getByRole("searchbox", { name: "搜尋姓名或 Email" })).toHaveValue("reader");
    expect(screen.getByRole("link", { name: /已確認 7/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /待確認 4/ })).toHaveAttribute(
      "href",
      expect.stringMatching(/status=PENDING/)
    );
    expect(screen.getByRole("link", { name: "上一頁" })).toHaveAttribute(
      "href",
      expect.stringContaining("status=CONFIRMED")
    );
    expect(screen.getByText("近 7 天確認 3 位")).toBeInTheDocument();
    expect(screen.getByText("近 30 天確認 9 位")).toBeInTheDocument();
  });

  it("以文字顯示狀態與未提供姓名，不只依賴顏色", () => {
    render(<NewsletterSubscriptionListClient {...commonProps} />);

    expect(screen.getAllByText("已確認").length).toBeGreaterThan(0);
    expect(screen.getByText("未提供")).toBeInTheDocument();
  });

  it("可單筆複製 Email 並顯示成功回饋", async () => {
    render(<NewsletterSubscriptionListClient {...commonProps} />);

    await userEvent.click(screen.getAllByRole("button", { name: /複製.*Email/ })[0]);

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("reader1@example.com");
    expect(screen.getByRole("status")).toHaveTextContent("已複製");
  });

  it("無法複製時提示手動選取", async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error("denied"));
    render(<NewsletterSubscriptionListClient {...commonProps} />);
    await userEvent.click(screen.getAllByRole("button", { name: /複製.*Email/ })[0]);
    expect(await screen.findByRole("alert")).toHaveTextContent("請手動選取");
  });

  it("載入失敗時提供 retry 且不顯示 PII 或偽造零統計", async () => {
    render(
      <NewsletterSubscriptionListClient
        {...commonProps}
        items={[]}
        counts={{ PENDING: 0, CONFIRMED: 0, UNSUBSCRIBED: 0 }}
        growth={{ last7Days: 0, last30Days: 0 }}
        loadError
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("系統發生錯誤");
    expect(screen.queryByText("reader1@example.com")).not.toBeInTheDocument();
    expect(screen.queryByText("已確認 0")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "重新載入" }));
    expect(refreshMock).toHaveBeenCalled();
  });

  it("不提供人工確認、復訂、取消、刪除、匯出、批次或寄信操作", () => {
    render(<NewsletterSubscriptionListClient {...commonProps} />);

    expect(screen.queryByText(/人工確認|復訂|恢復|重新訂閱|取消訂閱|批次複製|匯出|刪除|群發|寄信/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /匯出|刪除|恢復|重新訂閱/ })).toBeNull();
  });
});
