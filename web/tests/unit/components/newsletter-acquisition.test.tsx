import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NewsletterAcquisition } from "@/components/newsletter-acquisition";
import { getNewsletterAcquisitionState } from "@/modules/newsletter";
import { siteSettingsQueries } from "@/lib/server-queries";

vi.mock("@/lib/server-queries", () => ({ siteSettingsQueries: { getNewsletterSettings: vi.fn(async () => ({ newsletterRetentionDays: 365 })) } }));

vi.mock("@/modules/newsletter", () => ({
  getNewsletterAcquisitionState: vi.fn(),
}));

vi.mock("@/components/newsletter-form", () => ({
  NewsletterForm: ({ available, compact }: { available: boolean; compact: boolean }) => (
    <div data-testid="newsletter-form" data-available={String(available)} data-compact={String(compact)} />
  ),
}));

describe("NewsletterAcquisition", () => {
  beforeEach(() => vi.clearAllMocks());

  it("hides the complete placement when the global switch is off", async () => {
    vi.mocked(getNewsletterAcquisitionState).mockResolvedValue("hidden");

    const ui = await NewsletterAcquisition({ className: "placement" });
    const { container } = render(ui);

    expect(container).toBeEmptyDOMElement();
  });

  it("keeps deferred acquisition enabled", async () => {
    vi.mocked(getNewsletterAcquisitionState).mockResolvedValue("deferred");
    render(await NewsletterAcquisition({}));
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-available", "true");
    expect(siteSettingsQueries.getNewsletterSettings).toHaveBeenCalledTimes(1);
  });

  it("renders the shared form as available when all runtime settings are valid", async () => {
    vi.mocked(getNewsletterAcquisitionState).mockResolvedValue("available");

    render(await NewsletterAcquisition({ compact: true }));

    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-available", "true");
    expect(screen.getByTestId("newsletter-form")).toHaveAttribute("data-compact", "true");
  });

  it("keeps the placement visible but fail-closed when enabled configuration is unavailable", async () => {
    vi.mocked(getNewsletterAcquisitionState).mockResolvedValue("unavailable");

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
