import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { NewsletterConfirmationClient } from "@/components/newsletter-confirmation-client";
import { NewsletterManagementClient } from "@/components/newsletter-management-client";
import ConfirmPage from "@/app/(frontend)/newsletter/confirm/page";
import ManagePage from "@/app/(frontend)/newsletter/manage/page";

vi.mock("@/lib/server-queries", () => ({
  newsletterQueries: { getManagementState: vi.fn(async () => "unavailable") },
}));

describe("Newsletter fragment lifecycle pages", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => vi.unstubAllGlobals());

  it("confirmation consumes the fragment, clears it immediately, and never auto-posts", async () => {
    window.history.replaceState({}, "", "/newsletter/confirm#confirmation-secret");

    render(<NewsletterConfirmationClient />);

    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(window.location.pathname).toBe("/newsletter/confirm");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "確認訂閱" })).toBeEnabled();
  });

  it("preserves the first fragment value across Strict Mode effect replay", async () => {
    window.history.replaceState({}, "", "/newsletter/confirm#strict-secret");

    render(
      <StrictMode>
        <NewsletterConfirmationClient />
      </StrictMode>
    );

    expect(await screen.findByRole("button", { name: "確認訂閱" })).toBeEnabled();
    expect(window.location.hash).toBe("");
  });

  it("confirmation POSTs the token and optional name only after explicit submit", async () => {
    window.history.replaceState({}, "", "/newsletter/confirm#confirmation-secret");
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { confirmed: true } }),
    });
    render(<NewsletterConfirmationClient />);
    await screen.findByRole("button", { name: "確認訂閱" });

    fireEvent.change(screen.getByLabelText("姓名（選填）"), { target: { value: "  讀者  " } });
    fireEvent.click(screen.getByRole("button", { name: "確認訂閱" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/newsletter/confirm");
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      token: "confirmation-secret",
      name: "讀者",
    });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("訂閱已確認"));
  });

  it("confirmation without a fragment explains that a fresh link is required", async () => {
    window.history.replaceState({}, "", "/newsletter/confirm");
    render(<NewsletterConfirmationClient />);

    expect(await screen.findByRole("alert")).toHaveTextContent(/連結無效|重新申請/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("management requires a two-step explicit cancellation before POST", async () => {
    window.history.replaceState({}, "", "/newsletter/manage#management-secret");
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { unsubscribed: true } }),
    });
    render(<NewsletterManagementClient acquisitionAvailable={false} />);
    await waitFor(() => expect(window.location.hash).toBe(""));

    fireEvent.click(screen.getByRole("button", { name: "取消訂閱" }));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "確認取消訂閱" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/newsletter/unsubscribe");
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      token: "management-secret",
    });
    expect(await screen.findByText("已取消訂閱，不會再收到 Newsletter。")).toBeInTheDocument();
  });

  /** 開啟管理連結並完成兩步取消。 */
  async function submitUnsubscribe() {
    window.history.replaceState({}, "", "/newsletter/manage#management-secret");
    render(<NewsletterManagementClient acquisitionAvailable={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "取消訂閱" }));
    fireEvent.click(screen.getByRole("button", { name: "確認取消訂閱" }));
  }

  it.each([
    ["server error", () => Promise.resolve({ ok: false, status: 500, json: async () => ({ success: false }) })],
    ["dropped connection", () => Promise.reject(new TypeError("network"))],
  ])("management offers a retry with the same token after a %s", async (_label, failure) => {
    fetchMock.mockImplementationOnce(failure);
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ success: true }) });
    await submitUnsubscribe();

    const retry = await screen.findByRole("button", { name: "重試取消訂閱" });
    expect(screen.queryByText(/無效或已逾期/)).not.toBeInTheDocument();
    fireEvent.click(retry);

    expect(await screen.findByText("已取消訂閱，不會再收到 Newsletter。")).toBeInTheDocument();
    expect(JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string)).toEqual({ token: "management-secret" });
  });

  it("management treats only a 400 as an invalid link and recovers when a new link arrives", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400, json: async () => ({ success: false }) });
    await submitUnsubscribe();
    expect(await screen.findByText(/無效或已逾期/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重試取消訂閱" })).not.toBeInTheDocument();

    window.history.replaceState({}, "", "/newsletter/manage#fresh-secret");
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(await screen.findByRole("button", { name: "取消訂閱" })).toBeEnabled();
    expect(screen.queryByText(/無效或已逾期/)).not.toBeInTheDocument();
  });

  it("confirmation keeps a server error distinct from an invalid link", async () => {
    window.history.replaceState({}, "", "/newsletter/confirm#confirmation-secret");
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({ success: false }) });
    render(<NewsletterConfirmationClient />);
    fireEvent.click(await screen.findByRole("button", { name: "確認訂閱" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("暫時無法完成確認"));
    expect(screen.getByRole("button", { name: "確認訂閱" })).toBeEnabled();
  });

  it("management consumes a fragment received after the page is already mounted", async () => {
    const hashObservedByHistoryWrapper: string[] = [];
    const nativeReplaceState = History.prototype.replaceState;
    Object.defineProperty(window.history, "replaceState", {
      configurable: true,
      value: function replaceState(...args: Parameters<History["replaceState"]>) {
        hashObservedByHistoryWrapper.push(window.location.hash);
        return nativeReplaceState.apply(this, args);
      },
    });
    let hashObservedByAnalytics: string | undefined;
    const observeHashLikeAnalytics = () => {
      hashObservedByAnalytics = window.location.hash;
    };
    window.addEventListener("hashchange", observeHashLikeAnalytics);
    window.history.replaceState({}, "", "/newsletter/manage");
    render(<NewsletterManagementClient acquisitionAvailable={false} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/管理連結無效/);

    nativeReplaceState.call(window.history, {}, "", "/newsletter/manage#management-same-document");
    fireEvent(window, new HashChangeEvent("hashchange"));
    window.removeEventListener("hashchange", observeHashLikeAnalytics);
    Reflect.deleteProperty(window.history, "replaceState");

    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(hashObservedByAnalytics).toBe("");
    expect(hashObservedByHistoryWrapper).not.toContain("#management-same-document");
    expect(screen.getByRole("button", { name: "取消訂閱" })).toBeEnabled();
  });

  it("clears the token on popstate before other listeners and keeps it through the following hashchange", async () => {
    window.history.replaceState({}, "", "/newsletter/manage");
    let hashObservedByAnalytics: string | undefined;
    const observe = () => { hashObservedByAnalytics = window.location.hash; };
    window.addEventListener("popstate", observe);
    render(<NewsletterManagementClient acquisitionAvailable={false} />);
    await screen.findByRole("alert");

    window.history.replaceState({}, "", "/newsletter/manage#management-popstate");
    fireEvent(window, new PopStateEvent("popstate"));
    fireEvent(window, new HashChangeEvent("hashchange"));
    window.removeEventListener("popstate", observe);

    expect(hashObservedByAnalytics).toBe("");
    expect(await screen.findByRole("button", { name: "取消訂閱" })).toBeEnabled();
  });

  it("management keeps the request-new-link interface visible but unavailable when acquisition is off", async () => {
    window.history.replaceState({}, "", "/newsletter/manage");
    render(<NewsletterManagementClient acquisitionAvailable={false} />);

    expect(await screen.findByText("取得新的管理連結")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "寄送管理連結" })).toBeDisabled();
  });

  it("server-rendered page markup never contains the client-only fragment token and includes no-JS guidance", async () => {
    window.history.replaceState({}, "", "/newsletter/confirm#must-not-render");

    const confirmHtml = renderToString(<ConfirmPage />);
    const manageHtml = renderToString(await ManagePage());

    expect(confirmHtml).not.toContain("must-not-render");
    expect(manageHtml).not.toContain("must-not-render");
    expect(confirmHtml).toContain("啟用 JavaScript");
    expect(manageHtml).toContain("啟用 JavaScript");
  });
});
