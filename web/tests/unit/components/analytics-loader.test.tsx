import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { markTrackingLoaded } from "@/lib/tracking-marker";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname }));
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="analytics" /> }));

import { AnalyticsLoader } from "@/components/analytics-loader";

describe("AnalyticsLoader", () => {
  beforeEach(() => {
    usePathname.mockReset();
    delete window.__linBlogTracking;
    sessionStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(["/newsletter/confirm", "/newsletter/manage"])("loads no third-party tracking on %s", (pathname) => {
    usePathname.mockReturnValue(pathname);
    render(<AnalyticsLoader><p>憑證內容</p></AnalyticsLoader>);
    expect(screen.queryByTestId("analytics")).not.toBeInTheDocument();
    expect(screen.getByText("憑證內容")).toBeVisible();
  });

  it.each(["/contact", "/login", "/admin", "/admin/inquiries", "/admin/inquiries/abc"])("個資頁 %s 不載入第三方追蹤", (pathname) => {
    usePathname.mockReturnValue(pathname);
    render(<AnalyticsLoader><p>敏感內容</p></AnalyticsLoader>);
    expect(screen.queryByTestId("analytics")).not.toBeInTheDocument();
    expect(screen.getByText("敏感內容")).toBeVisible();
  });

  it.each(["/newsletter/confirm", "/newsletter/manage", "/contact", "/login", "/admin/inquiries"])(
    "從已載入追蹤的文件換頁進入 %s 時自動隱藏內容，避免腳本讀取頁面資訊",
    (pathname) => {
      // jsdom 不支援 window.location.reload，會印出錯誤
      vi.spyOn(console, "error").mockImplementation(() => {});
      markTrackingLoaded();
      usePathname.mockReturnValue(pathname);

      const { container } = render(<AnalyticsLoader><p>敏感內容</p></AnalyticsLoader>);

      expect(container).not.toHaveTextContent("敏感內容");
      expect(screen.queryByTestId("analytics")).not.toBeInTheDocument();
    },
  );

  it.each(["/administrator-guide", "/contact/thanks", "/contacts", "/blog/contact", "/login-guide", "/blog/login"])("路徑相近的公開頁 %s 照常追蹤", (pathname) => {
    usePathname.mockReturnValue(pathname);
    render(<AnalyticsLoader><p>公開內容</p></AnalyticsLoader>);
    expect(screen.getByTestId("analytics")).toBeInTheDocument();
    expect(screen.getByText("公開內容")).toBeVisible();
  });

  it("keeps tracking on ordinary pages", () => {
    usePathname.mockReturnValue("/blog/newsletter");
    render(<AnalyticsLoader />);
    expect(screen.getByTestId("analytics")).toBeInTheDocument();
  });
});
