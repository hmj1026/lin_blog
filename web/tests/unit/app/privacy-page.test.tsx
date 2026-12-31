import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import PrivacyPage, { generateMetadata } from "@/app/(frontend)/privacy/page";
import { PRIVACY_NOTICE } from "@/content/privacy-notice";
import { NEWSLETTER_CONSENT_NOTICE_VERSION } from "@/modules/newsletter/client";
import { env } from "@/env";
import { CONTACT_CONSENT_VERSION } from "@/modules/inquiries/client";
import { siteSettingsQueries } from "@/lib/server-queries";

vi.mock("@/lib/server-queries", () => ({ siteSettingsQueries: { getDefault: vi.fn(async () => ({ siteName: "晴天" })), getNewsletterSettings: vi.fn(async () => ({ newsletterRetentionDays: 365 })) } }));

vi.mock("@/env", () => ({
  env: {
    NEWSLETTER_PRIVACY_EMAIL: "privacy@example.test",
    NEXT_PUBLIC_GA_ID: undefined,
    NEXT_PUBLIC_GTM_ID: undefined,
    NEXT_PUBLIC_FB_PIXEL_ID: undefined,
  },
}));

describe("Privacy page", () => {
  it("頁面和摘要使用站名", async () => {
    expect((await generateMetadata()).description).toContain("晴天");
    render(await PrivacyPage());
    expect(screen.getByText(/晴天 說明本站/)).toBeInTheDocument();
    expect(screen.getByText(/只提供 晴天 新文章摘要/)).toBeInTheDocument();
  });

  it("說明合作聯絡的收集欄位、用途、處理者、保存期限、聯絡方式與獨立同意", async () => {
    render(await PrivacyPage());
    const section = screen.getByRole("region", { name: "合作聯絡" });

    for (const text of [
      "稱呼", "Email", "邀約類型", "內容", "想詢問的服務", "每月行銷預算", "講題方向", "預計日期與人數", "體驗類型", "希望的合作形式", "選填",
      "回覆", "本站管理者", "Google reCAPTCHA", "不寫入資料庫", "180 天",
      "備份", "輪替週期", "Resend", "與 Newsletter 分開", CONTACT_CONSENT_VERSION,
    ]) {
      expect(section).toHaveTextContent(text);
    }
    expect(screen.getByRole("link", { name: "privacy@example.test" })).toBeInTheDocument();
  });

  it("設定讀取失敗仍顯示網域及保存政策提示", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://fallback.example.test");
    try {
      vi.mocked(siteSettingsQueries.getDefault).mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new Error());
      vi.mocked(siteSettingsQueries.getNewsletterSettings).mockRejectedValueOnce(new Error());
      expect((await generateMetadata()).description).toContain("fallback.example.test");
      const { container } = render(await PrivacyPage());
      expect(container).toHaveTextContent("fallback.example.test");
      expect(container).toHaveTextContent("目前保存政策暫時無法讀取");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  beforeEach(async () => {
    env.NEWSLETTER_PRIVACY_EMAIL = "privacy@example.test";
    env.NEXT_PUBLIC_GA_ID = undefined;
    env.NEXT_PUBLIC_GTM_ID = undefined;
    env.NEXT_PUBLIC_FB_PIXEL_ID = undefined;
  });

  it("provides site contact without requiring a transport privacy mailbox", async () => {
    env.NEWSLETTER_PRIVACY_EMAIL = undefined;
    render(await PrivacyPage());
    expect(screen.getByRole("link", { name: "聯絡本站" })).toHaveAttribute("href", "/#footer-contact");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("is a public responsive document with source-controlled metadata", async () => {
    const { container } = render(await PrivacyPage());

    expect(screen.getByRole("heading", { level: 1, name: "隱私權說明" })).toBeInTheDocument();
    expect(container.querySelector("article.section-shell")).toBeInTheDocument();
    expect(screen.getByText(`版本：${PRIVACY_NOTICE.version}`)).toBeInTheDocument();
    expect(screen.getByText(`生效日期：${PRIVACY_NOTICE.effectiveDate}`)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(siteSettingsQueries.getNewsletterSettings).toHaveBeenCalled();
  });

  it("uses the Newsletter domain consent version as the disclosure SSOT", async () => {
    render(await PrivacyPage());

    expect(PRIVACY_NOTICE.newsletterConsentVersion).toBe(NEWSLETTER_CONSENT_NOTICE_VERSION);
    expect(screen.getByText(`Newsletter 同意聲明版本：${NEWSLETTER_CONSENT_NOTICE_VERSION}`)).toBeInTheDocument();
  });

  it("discloses actual Newsletter collection, lifecycle, processor, retention, and choices", async () => {
    const { container } = render(await PrivacyPage());

    for (const text of [
      /先收集 Email/,
      /Double Opt-in/,
      /選填姓名/,
      /Resend/,
      /30 天/,
      /365 天/,
      /防止誤寄/,
      /最多每週一次/,
      /不含廣告、第三方推廣或資料販售/,
      /不使用開信、點擊追蹤或追蹤像素/,
    ]) {
      expect(container).toHaveTextContent(text);
    }
    expect(screen.getByRole("link", { name: "管理或取消 Newsletter" })).toHaveAttribute(
      "href",
      "/newsletter/manage"
    );
  });

  it("說明訂閱位置、匯出、依要求永久刪除與備份清除方式", async () => {
    const { container } = render(await PrivacyPage());

    for (const text of [/表單位置（頁尾、文章頁或首頁區塊）/, /匯出/, /永久刪除/, /備份.*輪替週期/, /取消訂閱不等於刪除/]) {
      expect(container.querySelector('[aria-labelledby="newsletter-privacy"]')).toHaveTextContent(text);
    }
    expect(container).not.toHaveTextContent("這不是一般個資刪除申請流程");
  });

  it("covers local analytics, Google reCAPTCHA, sessions, security audit, and monitored contact", async () => {
    render(await PrivacyPage());

    expect(screen.getByRole("heading", { name: "站內分析" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Google reCAPTCHA" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cookie 與登入工作階段" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "安全與稽核" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "privacy@example.test" })).toHaveAttribute(
      "href",
      "mailto:privacy@example.test"
    );
  });

  it("names only analytics integrations enabled in the current deployment", async () => {
    env.NEXT_PUBLIC_GA_ID = "G-TEST";
    env.NEXT_PUBLIC_FB_PIXEL_ID = "PIXEL-TEST";

    const { rerender } = render(await PrivacyPage());

    expect(screen.getByText(/此部署另啟用：Google Analytics、Meta Pixel/)).toHaveTextContent("只向 Google Analytics 記錄「已送出」，不含你填寫的任何內容");
    expect(screen.queryByText(/Google Tag Manager/)).not.toBeInTheDocument();

    env.NEXT_PUBLIC_GA_ID = undefined;
    env.NEXT_PUBLIC_FB_PIXEL_ID = undefined;
    rerender(await PrivacyPage());
    expect(screen.getByText(/此部署目前未啟用額外的第三方分析整合/)).toBeInTheDocument();
  });
});
