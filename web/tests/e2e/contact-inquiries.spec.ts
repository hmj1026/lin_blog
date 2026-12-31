import { readFile } from "node:fs/promises";
import { test, expect, type Browser } from "@playwright/test";
import { publishPage, savePageDraft } from "./helpers/page-drafts";
import { gotoSettled } from "./helpers/streaming";

const SETTINGS = "/api/admin/inquiries/settings";
/** APIRequestContext 不會自動帶 Origin；後台寫入要求同源。 */
const SAME_ORIGIN = { Origin: "http://localhost:3000" };

async function anonymousPage(browser: Browser) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  await context.route(/googletagmanager\.com|connect\.facebook\.net/, (route) => route.abort());
  return { page: await context.newPage(), close: () => context.close() };
}

test("合作聯絡：送出、處理、封存、匯出、刪除、還原與關閉表單", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const name = `E2E 訪客 ${stamp}`;
  const email = `visitor-${stamp}@example.test`;
  const original = (await (await page.request.get("/api/site-settings")).json()).data;
  const opened = await page.request.put(SETTINGS, { headers: SAME_ORIGIN, data: { showContact: true, showContactForm: true } });
  expect(opened.ok()).toBeTruthy();
  const visitor = await anonymousPage(browser);

  try {
    await test.step("訪客以舊網址參數開啟並送出", async () => {
      await visitor.page.goto("/contact?type=cooperation");
      await expect(visitor.page.getByLabel("邀約類型").locator("option:checked")).toHaveText("接案合作");
      await visitor.page.getByLabel("稱呼").fill(name);
      await visitor.page.getByLabel("Email").fill(email);
      await visitor.page.getByLabel("內容").fill("=1+1 想談合作");
      await visitor.page.getByRole("checkbox", { name: /我同意/ }).check();
      await visitor.page.getByTestId("recaptcha-stub-token-e2e-pass").click();
      await visitor.page.getByRole("button", { name: "送出" }).click();
      await expect(visitor.page).toHaveURL(/\/contact\/thanks$/);
      await expect(visitor.page.getByRole("status").filter({ hasText: "已收到" })).toBeFocused();
    });

    await test.step("感謝頁送出一次不含個資的 GA4 事件，重新整理不重複計算", async () => {
      const layer = () => visitor.page.evaluate(() =>
        ((window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? []).map((entry) => Array.from(entry)));
      const events = async () => (await layer()).filter(([command]) => command === "event");
      await expect.poll(events).toEqual([["event", "contact_submitted"]]);
      // 設定完成前送出的事件會被 GA4 捨棄
      const commands = (await layer()).map(([command]) => command).filter((command) => typeof command === "string");
      expect(commands.indexOf("event")).toBeGreaterThan(commands.indexOf("config"));
      expect(JSON.stringify(await layer())).not.toContain(email);

      await visitor.page.reload();
      await expect(visitor.page.getByRole("status").filter({ hasText: "已收到" })).toBeVisible();
      await expect.poll(async () => (await layer()).some(([command]) => command === "config")).toBe(true);
      expect(await events()).toEqual([]);
    });

    await test.step("清單只顯示遮蔽的 Email，詳情可處理", async () => {
      await gotoSettled(page, "/admin/inquiries?status=UNREAD");
      const row = page.getByRole("row").filter({ hasText: name });
      await expect(row).toContainText("v***@example.test");
      await expect(page.locator("body")).not.toContainText(email);
      await row.getByRole("link", { name: `查看 ${name} 的聯絡` }).click();
      await expect(page.getByText(email)).toBeVisible();
      await expect(page.getByRole("link", { name: "寄送 Email" })).toHaveAttribute("href", `mailto:${email}`);
      await page.getByRole("button", { name: "標記處理中" }).click();
      await expect(page.getByText("已標記為處理中")).toBeVisible();
    });

    const detailUrl = page.url();
    const save = async (status: string) => {
      await page.getByLabel("處理狀態").selectOption(status);
      await page.getByRole("button", { name: "儲存", exact: true }).click();
      await expect(page.getByText("已儲存", { exact: true })).toBeVisible();
    };
    const confirmDelete = async () => {
      await page.getByRole("button", { name: "刪除", exact: true }).click();
      await page.getByRole("button", { name: "確認刪除" }).click();
    };

    await test.step("封存後不能刪除", async () => {
      await page.getByLabel("內部備註").fill("E2E 備註");
      await save("ARCHIVED");
      await confirmDelete();
      await expect(page.getByRole("alert").filter({ hasText: "解除封存" })).toBeVisible();
    });

    await test.step("解除封存後匯出", async () => {
      await gotoSettled(page, "/admin/inquiries?status=CLOSED");
      await expect(page.getByRole("row").filter({ hasText: name })).toContainText("封存");
      await gotoSettled(page, detailUrl);
      await save("DECLINED");
      await gotoSettled(page, "/admin/inquiries?status=DECLINED");
      await page.getByRole("button", { name: "匯出 CSV" }).click();
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "確認匯出" }).click();
      const csv = await readFile(await (await download).path(), "utf8");
      expect(csv).toContain(email);
      expect(csv).toContain("E2E 備註");
      expect(csv).toContain(`"'=1+1 想談合作"`);
    });

    await test.step("刪除後由已刪除清單還原", async () => {
      await gotoSettled(page, detailUrl);
      await confirmDelete();
      await expect(page).toHaveURL(/\/admin\/inquiries$/);
      await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
      await gotoSettled(page, "/admin/inquiries?deleted=1");
      await page.getByRole("button", { name: `還原 ${name} 的聯絡` }).click();
      await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
      await gotoSettled(page, "/admin/inquiries?status=DECLINED");
      await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(1);
    });

    await test.step("關閉表單後退回原有聯絡方式，直接呼叫也被拒絕", async () => {
      await gotoSettled(page, "/admin/inquiries/settings");
      await page.getByLabel("啟用合作聯絡表單").uncheck();
      await page.getByRole("button", { name: "儲存設定" }).click();
      await expect(page.getByText("已儲存", { exact: true })).toBeVisible();

      await visitor.page.goto("/contact");
      await expect(visitor.page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(visitor.page.getByLabel("稱呼")).toHaveCount(0);
      const rejected = await visitor.page.request.post("/api/contact", {
        data: { submissionId: `e2e-closed-${stamp}`, name, email, typeId: "x", message: "m", consent: true, captchaToken: "e2e-pass" },
      });
      expect(rejected.status()).toBe(503);
    });
  } finally {
    await visitor.close();
    const restored = await page.request.put(SETTINGS, { headers: SAME_ORIGIN, data: { showContact: original.showContact, showContactForm: false } });
    expect(restored.ok()).toBeTruthy();
  }
});

test("儲存合作邀約草稿後，公開頁不變，合作聯絡表單照常可送出；發布後公開頁才更新", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const collaboration = "/api/site-pages/collaboration";
  const stamp = Date.now();
  const originalPage = (await (await page.request.get(collaboration)).json()).data;
  const originalSettings = (await (await page.request.get("/api/site-settings")).json()).data;
  const saveSettings = async (data: object) =>
    expect((await page.request.put(SETTINGS, { headers: SAME_ORIGIN, data })).ok()).toBeTruthy();
  const visitor = await anonymousPage(browser);

  try {
    await saveSettings({ showContact: true, showContactForm: true });
    await publishPage(page, "collaboration", { ...originalPage, title: `公開 ${stamp}`, published: true });
    await savePageDraft(page, "collaboration", { ...originalPage, title: `草稿 ${stamp}`, published: true });

    await visitor.page.goto("/collaboration");
    await expect(visitor.page.getByRole("heading", { level: 1 })).toHaveText(`公開 ${stamp}`);
    await gotoSettled(page, "/admin/preview/collaboration");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`草稿 ${stamp}`);

    await visitor.page.goto("/contact?type=cooperation");
    await visitor.page.getByLabel("稱呼").fill(`E2E 草稿 ${stamp}`);
    await visitor.page.getByLabel("Email").fill(`draft-${stamp}@example.test`);
    await visitor.page.getByLabel("內容").fill("想談合作");
    await visitor.page.getByRole("checkbox", { name: /我同意/ }).check();
    await visitor.page.getByTestId("recaptcha-stub-token-e2e-pass").click();
    await visitor.page.getByRole("button", { name: "送出" }).click();
    await expect(visitor.page).toHaveURL(/\/contact\/thanks$/);

    // 發布以編輯頁操作：另一人先存的草稿，管理者開啟後可直接發布
    await gotoSettled(page, "/admin/collaboration");
    await page.getByRole("button", { name: "發布", exact: true }).click();
    await expect(page.getByText("已發布", { exact: true })).toBeVisible();
    await visitor.page.goto("/collaboration");
    await expect(visitor.page.getByRole("heading", { level: 1 })).toHaveText(`草稿 ${stamp}`);
  } finally {
    await visitor.close();
    await publishPage(page, "collaboration", originalPage);
    await saveSettings({ showContact: originalSettings.showContact, showContactForm: false });
  }
});

test("合作邀約未發布時以不可快取的 301 轉到合作聯絡", async ({ page }) => {
  const collaboration = "/api/site-pages/collaboration";
  const originalPage = (await (await page.request.get(collaboration)).json()).data;
  const originalSettings = (await (await page.request.get("/api/site-settings")).json()).data;
  const setPublished = (published: boolean) => publishPage(page, "collaboration", { ...originalPage, published });
  const setContact = async (showContact: boolean) =>
    expect((await page.request.put(SETTINGS, { headers: SAME_ORIGIN, data: { showContact } })).ok()).toBeTruthy();
  const open = () => page.request.get("/collaboration", { maxRedirects: 0 });

  try {
    await setPublished(false);
    await setContact(true);
    const redirected = await open();
    expect(redirected.status()).toBe(301);
    expect(redirected.headers()["location"]).toContain("/contact");
    expect(redirected.headers()["cache-control"]).toBe("no-store");

    await setPublished(true);
    expect((await open()).status()).toBe(200);

    await setPublished(false);
    await setContact(false);
    expect((await open()).status()).toBe(404);
  } finally {
    await setPublished(originalPage.published);
    await setContact(originalSettings.showContact);
  }
});
