import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NewsletterAcquisition } from "@/components/newsletter-acquisition";
import { NewsletterForm } from "@/components/newsletter-form";
import { newsletterQueries, siteSettingsQueries } from "@/lib/server-queries";

vi.mock("@/components/captcha/use-recaptcha", () => ({
  useRecaptcha: () => ({ captchaToken: "token", captchaUnavailable: false, resetCaptcha: vi.fn() }),
}));
vi.mock("@/components/captcha/recaptcha-field", () => ({ RecaptchaField: () => null }));
vi.mock("@/lib/server-queries", () => ({
  newsletterQueries: { getAcquisitionState: vi.fn() },
  siteSettingsQueries: { getDefault: vi.fn() },
}));

afterEach(() => vi.unstubAllGlobals());

/** 填寫並送出表單，回傳送出的內容。 */
async function submit() {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ success: true, data: { accepted: true } }), { status: 202 }));
  vi.stubGlobal("fetch", fetchMock);
  await userEvent.type(screen.getByRole("textbox", { name: "Email" }), "reader@example.com");
  await userEvent.click(screen.getByRole("button", { name: "訂閱電子報" }));
  return JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
}

describe("訂閱表單的位置與文案", () => {
  it.each(["FOOTER", "ARTICLE", "HOME"] as const)("送出固定位置代號 %s", async (placement) => {
    render(<NewsletterForm siteName="晴天" placement={placement} />);
    expect((await submit()).placement).toBe(placement);
  });

  it("版型放置訂閱表單時型別要求指定位置", () => {
    // 由 typecheck 驗證：漏傳位置的新版型無法通過建置
    const missing = () => [
      // @ts-expect-error 訂閱模式必須指定位置
      <NewsletterForm key="form" siteName="晴天" />,
      // @ts-expect-error 招募入口必須指定位置
      NewsletterAcquisition({}),
    ];
    expect(missing).toBeTypeOf("function");
  });

  it("使用後台的標題、說明與確認信提示，寄送頻率承諾維持顯示", async () => {
    render(<NewsletterForm placement="HOME" siteName="晴天" title="晴天週報" description="每週整理一篇實作筆記。" confirmHint="請一併查看垃圾信匣。" />);

    expect(screen.getByRole("heading", { name: "晴天週報" })).toBeInTheDocument();
    expect(screen.getByText("每週整理一篇實作筆記。")).toBeInTheDocument();
    expect(screen.getByText("最多每週一次，收到 晴天 的新文章摘要。")).toBeInTheDocument();
    expect(screen.queryByText("請一併查看垃圾信匣。")).toBeNull();

    await submit();

    expect(screen.getByRole("status")).toHaveTextContent("請一併查看垃圾信匣。");
  });

  it("寄信尚未啟用時不顯示確認信提示", async () => {
    render(<NewsletterForm placement="HOME" siteName="晴天" deferred confirmHint="請一併查看垃圾信匣。" />);
    await submit();
    expect(screen.getByRole("status")).not.toHaveTextContent("垃圾信匣");
  });

  it("後台未填時使用預設標題", () => {
    render(<NewsletterForm placement="HOME" siteName="晴天" title={null} description={null} />);
    expect(screen.getByRole("heading", { name: "訂閱電子報" })).toBeInTheDocument();
  });

  it("招募入口把版型位置與目前文案交給表單", async () => {
    vi.mocked(newsletterQueries.getAcquisitionState).mockResolvedValue({ state: "available", retentionDays: 180 });
    vi.mocked(siteSettingsQueries.getDefault).mockResolvedValue({
      siteName: "晴天", newsletterTitle: "晴天週報", newsletterDesc: "說明文字", newsletterConfirmHint: "提示文字",
    } as never);

    render(await NewsletterAcquisition({ placement: "HOME" }));

    expect(screen.getByRole("heading", { name: "晴天週報" })).toBeInTheDocument();
    expect(screen.getByText("說明文字")).toBeInTheDocument();
    expect((await submit()).placement).toBe("HOME");
  });
});
