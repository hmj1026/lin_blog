import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname }));
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="analytics" /> }));

import { AnalyticsLoader } from "@/components/analytics-loader";

describe("AnalyticsLoader", () => {
  beforeEach(() => usePathname.mockReset());

  it.each(["/newsletter/confirm", "/newsletter/manage"])("loads no third-party tracking on %s", (pathname) => {
    usePathname.mockReturnValue(pathname);
    render(<AnalyticsLoader />);
    expect(screen.queryByTestId("analytics")).not.toBeInTheDocument();
  });

  it("keeps tracking on ordinary pages", () => {
    usePathname.mockReturnValue("/blog/newsletter");
    render(<AnalyticsLoader />);
    expect(screen.getByTestId("analytics")).toBeInTheDocument();
  });
});
