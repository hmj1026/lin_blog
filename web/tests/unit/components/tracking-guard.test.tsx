import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";

vi.mock("@/env.public", () => ({ publicEnv: { NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "e2e-test", NODE_ENV: "test" } }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/login",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));

import LoginPage from "@/app/login/page";
import { AnalyticsLoader } from "@/components/analytics-loader";
import { ContactForm } from "@/components/contact/contact-form";
import { TrackingGuard } from "@/components/tracking-guard";
import { markTrackingLoaded } from "@/lib/tracking-marker";

const secret = <p>visitor@example.test</p>;
const clearMarker = () => { delete window.__linBlogTracking; };

describe("個資頁在載入過第三方追蹤的文件中", () => {
  beforeEach(() => {
    clearMarker();
    sessionStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it("沒有標記時照常顯示，不重新載入", () => {
    const reload = vi.fn();

    render(<TrackingGuard reload={reload}>{secret}</TrackingGuard>);

    expect(screen.getByText("visitor@example.test")).toBeVisible();
    expect(reload).not.toHaveBeenCalled();
  });

  it("有標記時不渲染內容，重新載入一次", () => {
    markTrackingLoaded();
    const reload = vi.fn();

    const { container } = render(<TrackingGuard reload={reload}>{secret}</TrackingGuard>);

    expect(container).not.toHaveTextContent("visitor@example.test");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("剛重新載入過仍有標記時不再自動重載，也不顯示內容，改由使用者重新整理", async () => {
    markTrackingLoaded();
    const reload = vi.fn();
    render(<TrackingGuard reload={reload}>{secret}</TrackingGuard>).unmount();

    const { container } = render(<TrackingGuard reload={reload}>{secret}</TrackingGuard>);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(container).not.toHaveTextContent("visitor@example.test");
    await userEvent.click(screen.getByRole("button", { name: "重新整理" }));
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("重新載入後在乾淨的文件掛載過，下一次仍會重新載入", () => {
    const reload = vi.fn();
    markTrackingLoaded();
    render(<TrackingGuard reload={reload} />).unmount();
    clearMarker();
    render(<TrackingGuard reload={reload} />).unmount();
    markTrackingLoaded();

    render(<TrackingGuard reload={reload} />);

    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("無法使用 sessionStorage 時仍重新載入", () => {
    for (const method of ["getItem", "setItem", "removeItem"] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error("denied"); });
    }
    vi.spyOn(console, "warn").mockImplementation(() => {});
    markTrackingLoaded();
    const reload = vi.fn();

    render(<TrackingGuard reload={reload}>{secret}</TrackingGuard>);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("伺服器輸出照常包含內容，直接進入時不受影響", () => {
    markTrackingLoaded();

    expect(renderToString(<TrackingGuard>{secret}</TrackingGuard>)).toContain("visitor@example.test");
  });

  it("登入頁經根版面守門在重新載入完成前不顯示密碼欄位", () => {
    // jsdom 不支援重新載入，只會印出錯誤
    vi.spyOn(console, "error").mockImplementation(() => {});
    markTrackingLoaded();

    const { container } = render(<AnalyticsLoader><LoginPage /></AnalyticsLoader>);

    expect(container.querySelector("input[type='password']")).toBeNull();
  });

  it("聯絡表單在重新載入完成前停用", () => {
    markTrackingLoaded();

    const { container } = render(<ContactForm types={[{ id: "t1", slug: "project", name: "接案合作", hint: null, fieldGroup: "PROJECT" }]} services={[]} />);

    for (const control of container.querySelectorAll("input, select, textarea, button")) expect(control).toBeDisabled();
  });
});
