import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NewsletterAcquisition } from "@/components/newsletter-acquisition";
import { logger } from "@/lib/logger";
import { newsletterQueries } from "@/lib/server-queries";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

vi.mock("@/lib/server-queries", () => ({
  siteSettingsQueries: { getDefault: vi.fn(async () => ({ siteName: "晴天" })) },
  newsletterQueries: { getAcquisitionState: vi.fn() },
}));

vi.mock("@/components/newsletter-form", () => ({
  NewsletterForm: ({ siteName, available, compact, retentionDays }: { siteName: string; available: boolean; compact: boolean; retentionDays?: number }) => (
    <div data-name={siteName} data-testid="newsletter-form" data-available={String(available)} data-compact={String(compact)} data-retention-days={String(retentionDays)} />
  ),
}));

describe("NewsletterAcquisition", () => {
  beforeEach(() => vi.clearAllMocks());

  it("hides the complete placement when the global switch is off", async () => {
    vi.mocked(newsletterQueries.getAcquisitionState).mockResolvedValue({ state: "hidden", retentionDays: 365 });

    const ui = await NewsletterAcquisition({ placement: "HOME", className: "placement" });
    const { container } = render(ui);

    expect(container).toBeEmptyDOMElement();
  });

  it("keeps deferred acquisition enabled", async () => {
    vi.mocked(newsletterQueries.getAcquisitionState).mockResolvedValue({ state: "deferred", retentionDays: 365 });
    render(await NewsletterAcquisition({ placement: "HOME" }));
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-name", "晴天");
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-available", "true");
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-retention-days", "365");
  });

  it("renders the shared form as available when all runtime settings are valid", async () => {
    vi.mocked(newsletterQueries.getAcquisitionState).mockResolvedValue({ state: "available", retentionDays: 365 });

    render(await NewsletterAcquisition({ placement: "HOME", compact: true }));

    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-available", "true");
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-compact", "true");
  });

  it("keeps the placement visible but fail-closed when enabled configuration is unavailable", async () => {
    vi.mocked(newsletterQueries.getAcquisitionState).mockResolvedValue({ state: "unavailable", retentionDays: 365 });

    render(await NewsletterAcquisition({ placement: "HOME", className: "placement" }));

    expect(screen.getByRole("region", { name: "Newsletter 訂閱" })).toHaveClass("placement");
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-available", "false");
  });

  it("fails closed without hiding an enabled placement when state resolution throws", async () => {
    vi.mocked(newsletterQueries.getAcquisitionState).mockRejectedValue(new Error("settings unavailable"));

    render(await NewsletterAcquisition({ placement: "HOME" }));

    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-available", "false");
    expect(logger.error).toHaveBeenCalledWith("newsletter.acquisition_state_failed", { code: "QUERY_FAILED" });
  });
});
