import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NewsletterRecoveryClient } from "@/components/admin/newsletter-recovery-client";
import type { NewsletterRecoveryItem } from "@/modules/newsletter";
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const item: NewsletterRecoveryItem = { id: "job", purpose: "confirmation", status: "UNKNOWN", attempts: 1, firstAttemptAt: new Date("2026-09-05T12:00:00Z"), nextAttemptAt: null, errorCode: "RETRY_WINDOW_EXPIRED", canRetry: false };
afterEach(() => vi.unstubAllGlobals());
it("shows unknown work without offering retry or closure to view-only users", () => {
  render(<NewsletterRecoveryClient initialItems={[item]} canSend={false} />);
  expect(screen.getByText(/結果不明，需核對/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "核對後結案" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "排程安全重試" })).not.toBeInTheDocument();
});
it("requires an acknowledgment before requesting a non-delivery closure", async () => {
  const fetchMock = vi.fn<typeof fetch>(async (_url, init) => new Response(JSON.stringify({ success: true, data: init?.method === "POST" ? { id: "job", status: "CANCELLED" } : [] })));
  vi.stubGlobal("fetch", fetchMock);
  render(<NewsletterRecoveryClient initialItems={[item]} canSend />);
  fireEvent.click(screen.getByRole("button", { name: "核對後結案" }));
  expect(screen.getByRole("button", { name: "停止此工作重試" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: /我已核對服務商紀錄/ }));
  fireEvent.click(screen.getByRole("button", { name: "停止此工作重試" }));
  expect(await screen.findByRole("status")).toHaveTextContent("已停止此工作的後續重試");
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({ id: "job", action: "close", providerChecked: true });
});
it("重試前說明信件無法收回，確認後才排程", async () => {
  const fetchMock = vi.fn<typeof fetch>(async (_url, init) => new Response(JSON.stringify({ success: true, data: init?.method === "POST" ? { id: "job", status: "RETRYABLE" } : [] })));
  vi.stubGlobal("fetch", fetchMock);
  render(<NewsletterRecoveryClient initialItems={[{ ...item, status: "RETRYABLE", canRetry: true }]} canSend />);
  fireEvent.click(screen.getByRole("button", { name: "排程安全重試" }));
  expect(within(screen.getByRole("dialog")).getByRole("note")).toHaveTextContent("信件寄出後無法收回");
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "排程安全重試" }));
  fireEvent.click(screen.getByRole("button", { name: "確認重試" }));
  expect(await screen.findByRole("status")).toBeInTheDocument();
  expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({ id: "job", action: "retry" });
});
