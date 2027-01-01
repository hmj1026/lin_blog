import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupUser, useAutosaveClock } from "../../helpers/autosave-clock";
import { Prisma } from "@prisma/client";
import { ClassicCopyForm } from "@/components/admin/classic-copy-form";
import { AboutEditor } from "@/components/admin/content-editor/fixed-page-editor";
import { InquiryNotifyEmailForm } from "@/components/admin/inquiry-notify-email-form";
import { InquirySettingsClient } from "@/components/admin/inquiry-settings-client";
import { HomepageEditor } from "@/components/admin/homepage/homepage-editor";
import { NewsletterSettingsClient } from "@/components/admin/newsletter-settings-client";
import { SiteSettingsForm } from "@/components/admin/site-settings-form";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/admin/draft-preview", () => ({ DraftPreview: () => null }));
vi.mock("@/components/admin/post-form/content-editor-field", () => ({ ContentEditorField: () => null }));
vi.mock("@/components/admin/post-form/cover-uploader", () => ({
  CoverUploader: ({ onCoverChange, purpose }: {
    onCoverChange: (url: string) => void; purpose: string;
  }) => <button type="button" onClick={() => onCoverChange("/api/files/x")}>圖片欄位 {purpose}</button>,
}));

const fetchMock = vi.fn();
const blank = Object.fromEntries(Object.keys(Prisma.SiteSettingScalarFieldEnum).map((key) => [key, null]));
/** 開啟社群開關，網址欄位才會出現。 */
const site = {
  ...blank, showBlogLink: true, showAbout: false, showCases: true,
  showFacebook: true, showInstagram: true, showThreads: true, showLine: true,
} as never;

/** 改動目前畫面上每一個可輸入的控制項。文字欄位先改，開關後改，避免開關藏起欄位。 */
function touchAll() {
  for (const input of screen.queryAllByRole("textbox")) {
    fireEvent.change(input, { target: { value: (input as HTMLInputElement).type === "email" ? "a@example.test" : "改過的值" } });
  }
  for (const input of screen.queryAllByRole("spinbutton")) {
    fireEvent.change(input, { target: { value: String(Number((input as HTMLInputElement).value) + 1) } });
  }
  for (const button of screen.queryAllByRole("button", { name: /^圖片欄位 / })) fireEvent.click(button);
  for (const box of screen.queryAllByRole("checkbox")) fireEvent.click(box);
}

async function sentKeys(button: string): Promise<string[]> {
  await setupUser().click(screen.getByRole("button", { name: button }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  return Object.keys(JSON.parse(fetchMock.mock.calls[0][1].body as string));
}

/** 每個後台表單實際會送出的站點設定欄位。 */
const forms: Array<[string, () => Promise<string[]>]> = [
  ["站點設定", async () => {
    render(<SiteSettingsForm initialSettings={site} canUpload />);
    for (const tab of ["作者與品牌", "社群平台", "一般設定"]) {
      await setupUser().click(screen.getByRole("button", { name: tab }));
      touchAll();
    }
    return sentKeys("儲存變更");
  }],
  ["首頁草稿的頁面開關", async () => {
    render(<HomepageEditor initial={DEFAULT_HOMEPAGE} draft={null} publicRevision={0} canPublish categories={[]} posts={[]} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "關於我：公開頁面並顯示在導覽" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled(), { timeout: 3000 });
    const { content } = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    return Object.keys(content).filter((key) => key !== "sections" && key !== "navItems");
  }],
  ["經典版文案", async () => {
    render(<ClassicCopyForm initialSettings={site} active />);
    touchAll();
    return sentKeys("儲存經典版文案");
  }],
  ["通知信箱", async () => {
    render(<InquiryNotifyEmailForm initialEmail="" />);
    touchAll();
    return sentKeys("儲存通知信箱");
  }],
  ["合作聯絡表單設定", async () => {
    render(<InquirySettingsClient formReasons={[]} notificationReasons={[]} hasNotifyEmail initial={{
      showContact: false, contactTitle: "", contactDesc: "", showContactForm: false, contactSuccessMessage: "", inquiryNotifyEnabled: false,
    }} />);
    touchAll();
    return sentKeys("儲存設定");
  }],
  ["電子報設定", async () => {
    render(<NewsletterSettingsClient canConfigure initialSettings={{
      showNewsletter: false, newsletterEmailEnabled: false, newsletterRetentionDays: 90,
      newsletterDailyLimit: 80, newsletterMonthlyLimit: 2400, newsletterBackfillDailyLimit: 60,
      newsletterTitle: null, newsletterDesc: null, newsletterConfirmHint: null,
    }} />);
    touchAll();
    return sentKeys("儲存訂閱設定");
  }],
  ["關於我", async () => {
    render(<AboutEditor publicRevision={0} draft={null} canPublish
      initial={{
        aboutTitle: null, aboutContent: "", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false,
        aboutSeoTitle: null, aboutSeoDescription: null, aboutHideTitle: false,
        aboutExcerpt: null, aboutPortrait: null, aboutPortraitAlt: null,
      }} />);
    fireEvent.change(screen.getByRole("textbox", { name: "標題" }), { target: { value: "改過的標題" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled(), { timeout: 3000 });
    return Object.keys(JSON.parse(fetchMock.mock.calls[0][1].body as string).content);
  }],
];

/**
 * 沒有任何表單可編輯的欄位：系統欄位，以及前台沒有任何版型或 metadata 使用的欄位
 * （統計數字、社群區塊文案）。資料欄位與公開 API 仍保留。
 */
const NOT_EDITABLE = [
  "key", "createdAt", "updatedAt", "statsArticles", "statsSubscribers", "statsRating", "communityTitle", "communityDesc",
];

const OWNERS: Record<string, string[]> = {
  站點設定: [
    "siteName", "siteTagline", "siteDescription", "contactEmail", "copyrightText",
    "authorName", "authorTitle", "authorAvatar", "brandLogo",
    "showFacebook", "facebookUrl", "showInstagram", "instagramUrl", "showThreads", "threadsUrl", "showLine", "lineUrl",
  ],
  首頁草稿的頁面開關: [
    "showBlogLink", "showAbout", "showCases", "showSearchEntry", "showFooterSocial", "showFooterNewsletter",
  ],
  經典版文案: [
    "heroBadge", "heroTitle", "heroSubtitle", "heroImage", "featuredTitle", "featuredDesc", "categoriesTitle", "categoriesDesc",
    "latestTitle", "latestDesc",
  ],
  通知信箱: ["inquiryNotifyEmail"],
  調整建議規則: ["trafficAdviceRules"],
  合作聯絡表單設定: ["showContact", "contactTitle", "contactDesc", "showContactForm", "contactSuccessMessage", "inquiryNotifyEnabled"],
  電子報設定: [
    "showNewsletter", "newsletterEmailEnabled", "newsletterRetentionDays", "newsletterDailyLimit", "newsletterMonthlyLimit",
    "newsletterBackfillDailyLimit", "newsletterTitle", "newsletterDesc", "newsletterConfirmHint",
  ],
  關於我: [
    "aboutTitle", "aboutContent", "aboutAllowRawHtml", "aboutShowRawHtmlToc", "aboutSeoTitle", "aboutSeoDescription", "aboutHideTitle",
    "aboutExcerpt", "aboutPortrait", "aboutPortraitAlt",
  ],
};

useAutosaveClock();
describe("每個站點設定欄位只有一個編輯位置", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset().mockImplementation(async () => Response.json({ success: true, data: { revision: 1 } }));
  });

  it("資料表的每個可編輯欄位都列在唯一的表單", () => {
    const listed = Object.values(OWNERS).flat();
    const editable = Object.keys(Prisma.SiteSettingScalarFieldEnum).filter((key) => !NOT_EDITABLE.includes(key));

    expect([...listed].sort()).toEqual([...editable].sort());
  });

  it.each(forms)("「%s」表單送出的欄位與歸屬表一致", async (name, collect) => {
    const keys = await collect();
    cleanup();

    expect(keys.sort()).toEqual([...OWNERS[name]].sort());
  });
});
