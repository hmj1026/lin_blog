import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NewsletterAcquisition } from "@/components/newsletter-acquisition";
import { getNewsletterAcquisitionState } from "@/modules/newsletter";


vi.mock("@/modules/newsletter", () => ({
  getNewsletterAcquisitionState: vi.fn(),
}));

vi.mock("@/components/newsletter-form", () => ({
  NewsletterForm: ({ available, compact, retentionDays }: { available: boolean; compact: boolean; retentionDays?: number }) => (
    <div data-testid="newsletter-form" data-available={String(available)} data-compact={String(compact)} data-retention-days={String(retentionDays)} />
  ),
}));

describe("NewsletterAcquisition", () => {
  beforeEach(() => vi.clearAllMocks());

  it("hides the complete placement when the global switch is off", async () => {
    vi.mocked(getNewsletterAcquisitionState).mockResolvedValue({ state: "hidden", retentionDays: 365 });

    const ui = await NewsletterAcquisition({ className: "placement" });
    const { container } = render(ui);

    expect(container).toBeEmptyDOMElement();
  });

  it("keeps deferred acquisition enabled", async () => {
    vi.mocked(getNewsletterAcquisitionState).mockResolvedValue({ state: "deferred", retentionDays: 365 });
    render(await NewsletterAcquisition({}));
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-available", "true");
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-retention-days", "365");
  });

  it("renders the shared form as available when all runtime settings are valid", async () => {
    vi.mocked(getNewsletterAcquisitionState).mockResolvedValue({ state: "available", retentionDays: 365 });

    render(await NewsletterAcquisition({ compact: true }));

    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-available", "true");
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-compact", "true");
  });

  it("keeps the placement visible but fail-closed when enabled configuration is unavailable", async () => {
    vi.mocked(getNewsletterAcquisitionState).mockResolvedValue({ state: "unavailable", retentionDays: 365 });

    render(await NewsletterAcquisition({ className: "placement" }));

    expect(screen.getByRole("region", { name: "Newsletter 訂閱" })).toHaveClass("placement");
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-available", "false");
  });

  it("fails closed without hiding an enabled placement when state resolution throws", async () => {
    vi.mocked(getNewsletterAcquisitionState).mockRejectedValue(new Error("settings unavailable"));

    render(await NewsletterAcquisition({}));

    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-available", "false");
  });
});
