import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NewsletterTestClient } from "@/components/admin/newsletter-test-client";
import type { NewsletterAdministrationStatus } from "@/modules/newsletter";

const status: NewsletterAdministrationStatus = { emailEnabled: true, missingKeys: [], ready: false, latestTest: null, lastAcceptedAt: null,
  quota: { dailyUsed: 0, monthlyUsed: 0, dailyLimit: 80, monthlyLimit: 2400, backfillDailyLimit: 60, nextDay: new Date("2026-09-06T00:00:00Z"), nextMonth: new Date("2026-10-01T00:00:00Z") },
};
afterEach(() => vi.unstubAllGlobals());

it("does not offer a send action to view-only users", () => {
  render(<NewsletterTestClient initialStatus={status} canSend={false} />);
  expect(screen.queryByRole("button", { name: "提出管理者測試信" })).not.toBeInTheDocument();
  expect(screen.getByText(/服務商接受不代表實際到信/)).toBeInTheDocument();
});

it("reports queued after requesting a test and sends no recipient payload", async () => {
  const fetchMock = vi.fn<typeof fetch>(async (_url, init) => new Response(JSON.stringify({ success: true, data: init?.method === "POST" ? { id: "job", status: "QUEUED" } : { ...status, latestTest: { id: "job", status: "QUEUED", requestedAt: new Date(), acceptedAt: null, errorCode: null } } })));
  vi.stubGlobal("fetch", fetchMock);
  render(<NewsletterTestClient initialStatus={status} canSend />);
  fireEvent.click(screen.getByRole("button", { name: "提出管理者測試信" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("信件寄出後無法收回");
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "確認寄出" }));
  expect(await screen.findByRole("status")).toHaveTextContent("測試工作已建立");
  expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({});
  expect(await screen.findByText("最近測試：待寄送")).toBeInTheDocument();
});
