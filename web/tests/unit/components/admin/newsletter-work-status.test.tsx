import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NewsletterWorkStatus } from "@/components/admin/newsletter-work-status";

const worker = { lastStartedAt: null, lastFinishedAt: null, lastAttempts: 0, lastAccepted: 0, lastErrorCode: null, pauseCode: null, pausedUntil: null };

it("explains how to resume after an authentication pause", () => {
  render(<NewsletterWorkStatus status={{ counts: {}, worker: { ...worker, pauseCode: "AUTHENTICATION" } }} />);
  expect(screen.getByRole("status")).toHaveTextContent("測試被接受後會自動恢復寄送");
});

it("keeps the generic notice for other limits", () => {
  render(<NewsletterWorkStatus status={{ counts: {}, worker: { ...worker, pauseCode: "RATE_LIMITED" } }} />);
  expect(screen.getByRole("status")).toHaveTextContent("目前有寄送限制");
});
