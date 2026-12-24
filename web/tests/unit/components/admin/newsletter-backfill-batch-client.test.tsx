import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NewsletterBackfillBatchClient } from "@/components/admin/newsletter-backfill-batch-client";
import type { NewsletterBackfillPreviewResult } from "@/modules/newsletter";

const batch = { id: "batch", status: "ACTIVE", included: 3, skipped: 1, createdAt: "2026-09-05T00:00:00Z", updatedAt: "2026-09-05T00:00:00Z", progressAt: "2026-09-05T00:00:00Z", pauseCode: null,
  counts: { QUEUED: 2, ACCEPTED: 1, UNKNOWN: 0, SENDING: 0, RETRYABLE: 0, FAILED: 0, CANCELLED: 0, EXPIRED: 0 },
};
beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(new Date("2026-09-06T00:00:00Z").getTime()); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe("Newsletter batch controls", () => {
  it("presents aggregate progress without mutation controls for view-only users", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: [batch] }) })));
    render(<NewsletterBackfillBatchClient canSend={false} preview={null} />);
    await waitFor(() => expect(screen.getByText(/實際納入 3/)).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "暫停批次" })).not.toBeInTheDocument();
    expect(screen.getByText(/不代表送達或完成訂閱/)).toBeInTheDocument();
    expect(screen.getByText(/Cron 尚未前進/)).toBeInTheDocument();
  });
  it("requires an explicit cancellation acknowledgment and sends only the batch id", async () => {
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => ({ ok: true, json: async () => ({ success: true, data: init?.method === "POST" ? { ...batch, status: "CANCELLED" } : [batch] }) }));
    vi.stubGlobal("fetch", fetch);
    render(<NewsletterBackfillBatchClient canSend preview={null} />);
    const cancel = await screen.findByRole("button", { name: "取消批次" });
    await userEvent.click(cancel);
    const confirm = screen.getByRole("button", { name: "確認停止未開始工作" });
    expect(confirm).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: /我了解在途信件無法撤回/ }));
    await userEvent.click(confirm);
    expect(fetch).toHaveBeenCalledWith("/api/admin/subscribers/backfill/batches", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "cancel", id: "batch" }) }));
  });
  it("開始補寄前顯示收件數與無法收回，確認後才建立批次", async () => {
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => ({ ok: true, json: async () => ({ success: true, data: init?.method === "POST" ? batch : [] }) }));
    vi.stubGlobal("fetch", fetch);
    const preview = { id: "preview", readiness: { ready: true }, counts: { ELIGIBLE: 3 } } as NewsletterBackfillPreviewResult;
    render(<NewsletterBackfillBatchClient canSend preview={preview} />);
    await userEvent.click(screen.getByRole("button", { name: "開始補寄" }));
    expect(within(screen.getByRole("dialog")).getByRole("note")).toHaveTextContent(/寄信給 3 位申請者，已寄出的信件無法收回/);
    expect(fetch).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: "POST" }));
    await userEvent.click(screen.getByRole("button", { name: "確認開始" }));
    expect(await screen.findByRole("status")).toHaveTextContent("已建立批次");
    expect(fetch).toHaveBeenCalledWith("/api/admin/subscribers/backfill/batches", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "start", previewId: "preview" }) }));
  });
});
