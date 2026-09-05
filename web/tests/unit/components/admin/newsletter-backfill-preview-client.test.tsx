import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NewsletterBackfillPreviewClient } from "@/components/admin/newsletter-backfill-preview-client";
import type { NewsletterBackfillPreviewResult } from "@/modules/newsletter";
afterEach(() => vi.unstubAllGlobals());
const preview: NewsletterBackfillPreviewResult = { id: "preview", version: "deferred-confirmation-v1", cutoff: new Date("2026-09-05T12:00:00Z"), expiresAt: new Date("2026-09-05T12:30:00Z"),
  counts: { ELIGIBLE: 500, PROCESSED: 0, INACTIVE: 0, EXPIRED: 0, INSUFFICIENT_TIME: 0, LEGACY: 3 },
  filters: { status: "PENDING", source: "DEFERRED", noticeVersion: "2026-09-05-deferred-v1", minimumRemainingHours: 24 },
  readiness: { ready: false, emailEnabled: false, missingKeys: ["RESEND_API_KEY"], lastAcceptedAt: null },
  budget: { dailyRemaining: 80, monthlyRemaining: 2400, backfillDailyLimit: 60, nextDay: new Date("2026-09-06T00:00:00Z"), nextMonth: new Date("2026-10-01T00:00:00Z") }, minimumQuotaDays: 9,
};
it("does not allow view-only users to create a preview", () => {
  render(<NewsletterBackfillPreviewClient canSend={false} />);
  expect(screen.queryByRole("button", { name: "產生補寄預覽" })).not.toBeInTheDocument();
});
it("shows blocked readiness and a nine-day lower bound without offering a send action", async () => {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ success: true, data: preview })));
  vi.stubGlobal("fetch", fetchMock);
  render(<NewsletterBackfillPreviewClient canSend />);
  fireEvent.click(screen.getByRole("button", { name: "產生補寄預覽" }));
  expect(await screen.findByText(/至少 9 個有額度日/)).toBeInTheDocument();
  expect(screen.getByText(/RESEND_API_KEY/)).toBeInTheDocument();
  expect(screen.getByText(/開始時會重新核對/)).toBeInTheDocument();
  expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({});
  expect(screen.queryByRole("button", { name: "開始補寄" })).not.toBeInTheDocument();
});

vi.mock("@/components/admin/newsletter-backfill-batch-client", () => ({ NewsletterBackfillBatchClient: () => null }));
