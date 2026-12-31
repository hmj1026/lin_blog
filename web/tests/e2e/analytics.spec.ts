import { test, expect, type Page } from "@playwright/test";
import { AUTH_FILE, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from "./helpers/auth";
import { waitForNoPendingRequests } from "./helpers/network";
import { publishHomepage } from "./helpers/page-switches";
import type { SiteLayout } from "../../src/modules/site-appearance/domain";
import { gotoSettled } from "./helpers/streaming";

const TRACKING_HOSTS = /googletagmanager\.com|google-analytics\.com|facebook\.(?:net|com)/;
const TRACKING_SCRIPTS = "script#fb-pixel, script#_next-ga, script#_next-gtm";
const SAME_ORIGIN = { Origin: "http://localhost:3000" };

type ProbeWindow = Window & {
  __sameDocument?: boolean;
  next: { router: { push: (url: string) => void } };
};

/** 目前文件裡的第三方腳本與全域物件。 */
const trackingState = (page: Page) => page.evaluate((selector) => ({
  scripts: document.querySelectorAll(selector).length,
  globals: ["fbq", "dataLayer", "google_tag_manager", "gtag"].filter((name) => name in window),
}), TRACKING_SCRIPTS);
const STAFF_KEY = "lin-blog:staff-browser";
const CLEAN = { scripts: 0, globals: [] };

/** 標記目前文件；之後用 `expectReloaded` 確認已換成新文件。 */
const tagDocument = (page: Page) => page.evaluate(() => { (window as unknown as ProbeWindow).__sameDocument = true; });
const expectReloaded = (page: Page) => expect(async () => {
  expect(await page.evaluate(() => (window as unknown as ProbeWindow).__sameDocument ?? false)).toBe(false);
}).toPass();
const push = (page: Page, url: string) => page.evaluate((target) => (window as unknown as ProbeWindow).next.router.push(target), url);

async function blockTracking(page: Page) {
  await page.route("https://www.googletagmanager.com/**", (route) => route.abort());
  await page.route("https://connect.facebook.net/**", (route) => route.abort());
}

async function openTracked(page: Page, path = "/") {
  await gotoSettled(page, path);
  await expect(page.locator("script#fb-pixel")).toHaveCount(1);
  await expect.poll(async () => (await trackingState(page)).globals).toContain("fbq");
}

test.describe("Analytics scripts", () => {
  test("injects GA, GTM, and FB Pixel when ids are set", async ({ page }) => {
    await blockTracking(page);

    await gotoSettled(page, "/");
    await expect(page.locator("script#_next-ga")).toHaveAttribute(
      "src",
      /gtag\/js\?id=G-TEST123/
    );
    await expect(page.locator("script#_next-gtm")).toHaveAttribute(
      "src",
      /gtm\.js\?id=GTM-TEST123/
    );
    await expect(page.locator("script#fb-pixel")).toHaveCount(1);
  });

  for (const path of ["/contact", "/admin", "/admin/inquiries"]) {
    test.describe(`個資頁 ${path}`, () => {
      test.use({ storageState: AUTH_FILE });

      test("直接進入時不載入第三方追蹤，也不重新載入", async ({ page }) => {
        const trackingRequests: string[] = [];
        const documents: string[] = [];
        page.on("request", (request) => {
          if (TRACKING_HOSTS.test(request.url())) trackingRequests.push(new URL(request.url()).host);
          if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url());
        });
        await gotoSettled(page, path);
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await expect(page.getByRole("heading").first()).toBeVisible();
        await waitForNoPendingRequests(page);
        expect(trackingRequests).toEqual([]);
        expect(await trackingState(page)).toEqual(CLEAN);
        expect(documents).toHaveLength(1);
      });
    });
  }

  test.describe("已登入後台的瀏覽器", () => {
    test.use({ storageState: AUTH_FILE });

    test("進過後台後，前台不載入第三方追蹤", async ({ page }) => {
      await blockTracking(page);
      await gotoSettled(page, "/admin");
      await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), STAFF_KEY)).toBe("1");

      await gotoSettled(page, "/");
      // 頁首出現後台入口時，前台已完成 hydration
      await expect(page.locator("header summary").first()).toBeVisible();
      await waitForNoPendingRequests(page);
      expect(await trackingState(page)).toEqual(CLEAN);
    });
  });

  test.describe("登入頁", () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test("直接進入時不載入第三方追蹤，也不重新載入", async ({ page }) => {
      const trackingRequests: string[] = [];
      const documents: string[] = [];
      page.on("request", (request) => {
        if (TRACKING_HOSTS.test(request.url())) trackingRequests.push(new URL(request.url()).host);
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url());
      });
      await gotoSettled(page, "/login");
      await expect(page.getByLabel("密碼")).toBeVisible();
      await waitForNoPendingRequests(page);
      expect(trackingRequests).toEqual([]);
      expect(await trackingState(page)).toEqual(CLEAN);
      expect(documents).toHaveLength(1);
    });

    test("由首頁站內換頁進入時移除追蹤，登入後進後台不再重新載入", async ({ page }) => {
      await blockTracking(page);
      await openTracked(page);
      await tagDocument(page);
      await push(page, "/login");
      await expectReloaded(page);
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.locator("button[type='submit']")).toBeEnabled();
      expect(await trackingState(page)).toEqual(CLEAN);

      await tagDocument(page);
      await page.getByLabel("Email").fill(E2E_ADMIN_EMAIL);
      await page.getByLabel("密碼").fill(E2E_ADMIN_PASSWORD);
      await page.locator("button[type='submit']").click();
      await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
      await waitForNoPendingRequests(page);
      expect(await page.evaluate(() => (window as unknown as ProbeWindow).__sameDocument)).toBe(true);
      expect(await trackingState(page)).toEqual(CLEAN);
    });
  });

  test.describe("站內換頁進入個資頁", () => {
    test.use({ storageState: AUTH_FILE });

    test("整頁重新載入移除追蹤，保留類型預選；離開後追蹤恢復", async ({ page }) => {
      test.setTimeout(90_000);
      // 共用的登入狀態帶有後台標記，會停用追蹤；每次載入時移除，才能驗證腳本的清除與恢復
      await page.addInitScript((key) => localStorage.removeItem(key), STAFF_KEY);
      const original = (await (await page.request.get("/api/site-settings")).json()).data;
      // 只有編輯風版型的頁首有聯絡頁連結
      await gotoSettled(page, "/");
      const layout = (await page.locator("[data-site-layout]").getAttribute("data-site-layout"))!.toUpperCase();
      const setLayout = (value: string) => publishHomepage(page, { layout: value as SiteLayout });
      const setContact = async (data: Record<string, boolean>) =>
        expect((await page.request.put("/api/admin/inquiries/settings", { headers: SAME_ORIGIN, data })).ok()).toBeTruthy();

      // 自建類型，不依賴資料庫裡剩下哪些預設類型
      const slug = `probe-${Date.now()}`;
      const created = await page.request.post("/api/admin/inquiry-types", {
        headers: SAME_ORIGIN, data: { name: `預選類型 ${slug}`, slug, hint: "", enabled: true },
      });
      expect(created.ok()).toBeTruthy();
      const typeId = (await created.json()).data.id as string;

      try {
        await setLayout("EDITORIAL");
        await setContact({ showContact: true, showContactForm: true });
        await blockTracking(page);
        const type = page.getByLabel("邀約類型");

        await test.step("由首頁導覽進入聯絡頁", async () => {
          await openTracked(page);
          await tagDocument(page);
          await page.locator("header a[href='/contact']").first().click();
          await expectReloaded(page);
          await expect(page).toHaveURL(/\/contact$/);
          await expect(page.getByLabel("稱呼")).toBeEnabled();
          expect(await trackingState(page)).toEqual(CLEAN);
        });

        await test.step("離開聯絡頁後追蹤恢復，上一頁回來再次清除", async () => {
          await push(page, "/");
          await expect(page.locator("script#fb-pixel")).toHaveCount(1);
          await tagDocument(page);
          await page.goBack();
          await expectReloaded(page);
          await expect(page).toHaveURL(/\/contact$/);
          await expect(page.getByLabel("稱呼")).toBeEnabled();
          expect(await trackingState(page)).toEqual(CLEAN);
        });

        await test.step("保留查詢字串與 hash", async () => {
          await openTracked(page);
          await tagDocument(page);
          await push(page, `/contact?type=${slug}#form`);
          await expectReloaded(page);
          await expect(page).toHaveURL(new RegExp(`/contact\\?type=${slug}#form$`));
          await expect(page.getByLabel("稱呼")).toBeEnabled();
          await expect(type.locator("option:checked")).toHaveText(`預選類型 ${slug}`);
          expect(await trackingState(page)).toEqual(CLEAN);
        });

        await test.step("由前台的後台入口進入", async () => {
          await openTracked(page);
          await tagDocument(page);
          await page.locator("header summary").first().click();
          await page.locator("header").getByRole("link", { name: "後台" }).first().click();
          await expectReloaded(page);
          await expect(page).toHaveURL(/\/admin$/);
          await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
          expect(await trackingState(page)).toEqual(CLEAN);
        });
      } finally {
        await setLayout(layout);
        await setContact({ showContact: original.showContact, showContactForm: false });
        expect((await page.request.delete(`/api/admin/inquiry-types/${typeId}`, { headers: SAME_ORIGIN })).ok()).toBeTruthy();
      }
    });
  });

  for (const path of ["/newsletter/confirm", "/newsletter/manage"]) {
    test(`loads no third-party tracking on ${path}`, async ({ page }) => {
      const trackingRequests: string[] = [];
      page.on("request", (request) => {
        if (TRACKING_HOSTS.test(request.url())) trackingRequests.push(new URL(request.url()).host);
      });
      await gotoSettled(page, path);
      await expect(page.getByRole("alert").filter({ hasText: "連結無效" })).toBeVisible();
      await waitForNoPendingRequests(page);
      expect(trackingRequests).toEqual([]);
      await expect(page.locator(TRACKING_SCRIPTS)).toHaveCount(0);
    });
  }
});
