import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@next/third-parties/google", () => ({
  GoogleAnalytics: ({ gaId }: { gaId: string }) => <div data-testid="ga" data-gaid={gaId} />,
  GoogleTagManager: ({ gtmId }: { gtmId: string }) => <div data-testid="gtm" data-gtmid={gtmId} />,
}));

vi.mock("next/script", () => ({
  default: ({ id }: { id?: string }) => <script data-testid={id ?? "next-script"} />,
}));

describe("AnalyticsProvider", () => {
  beforeEach(() => {
    vi.resetModules();
    delete window.__linBlogTracking;
  });

  it.each([["GA-TEST", true], [undefined, false]])("GA id 為 %s 時設下本站的追蹤標記：%s", async (gaId, marked) => {
    vi.doMock("@/env.public", () => ({ publicEnv: { NEXT_PUBLIC_GA_ID: gaId } }));
    const { AnalyticsProvider } = await import("@/components/analytics-provider");

    render(<AnalyticsProvider />);

    expect(Boolean(window.__linBlogTracking)).toBe(marked);
  });

  it("renders analytics providers when ids are present", async () => {
    vi.doMock("@/env.public", () => ({
      publicEnv: {
        NEXT_PUBLIC_GA_ID: "GA-TEST",
        NEXT_PUBLIC_GTM_ID: "GTM-TEST",
        NEXT_PUBLIC_FB_PIXEL_ID: "FB-TEST",
      },
    }));

    const { AnalyticsProvider } = await import("@/components/analytics-provider");
    render(<AnalyticsProvider />);

    expect(screen.getByTestId("ga")).toHaveAttribute("data-gaid", "GA-TEST");
    expect(screen.getByTestId("gtm")).toHaveAttribute("data-gtmid", "GTM-TEST");
    expect(screen.getByTestId("fb-pixel")).toBeInTheDocument();
  });

  it("已登入後台的瀏覽器不載入任何第三方追蹤", async () => {
    vi.doMock("@/env.public", () => ({
      publicEnv: { NEXT_PUBLIC_GA_ID: "GA-TEST", NEXT_PUBLIC_GTM_ID: "GTM-TEST", NEXT_PUBLIC_FB_PIXEL_ID: "FB-TEST" },
    }));
    const { AnalyticsProvider } = await import("@/components/analytics-provider");
    const { markStaffBrowser, clearStaffBrowser } = await import("@/lib/tracking-marker");
    markStaffBrowser();
    delete window.__linBlogTracking;

    render(<AnalyticsProvider />);
    clearStaffBrowser();

    expect(screen.queryByTestId("ga")).toBeNull();
    expect(screen.queryByTestId("gtm")).toBeNull();
    expect(screen.queryByTestId("fb-pixel")).toBeNull();
    expect(window.__linBlogTracking).toBeUndefined();
  });

  it("renders nothing when ids are missing", async () => {
    vi.doMock("@/env.public", () => ({
      publicEnv: {
        NEXT_PUBLIC_GA_ID: undefined,
        NEXT_PUBLIC_GTM_ID: undefined,
        NEXT_PUBLIC_FB_PIXEL_ID: undefined,
      },
    }));

    const { AnalyticsProvider } = await import("@/components/analytics-provider");
    render(<AnalyticsProvider />);

    expect(screen.queryByTestId("ga")).toBeNull();
    expect(screen.queryByTestId("gtm")).toBeNull();
    expect(screen.queryByTestId("fb-pixel")).toBeNull();
  });
});
